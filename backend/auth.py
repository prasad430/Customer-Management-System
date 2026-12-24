"""Sign-in and authorization: the administrator in the environment, and accounts in DynamoDB.

Two kinds of account can sign in:

* The **bootstrap administrator**, configured in the environment (see ``set_admin.py``): a username,
  a salted PBKDF2 hash of the password (never the password) and the secret that signs tokens. It
  keeps working exactly as before, and is how the first database administrator is made.
* **Accounts** made on the Register page, kept in the Users table (see ``user_service.py``) with
  their roles (admin, user). They sign in with a username or an email.

A successful login returns a short-lived signed token that the browser sends as
``Authorization: Bearer <token>``. The token names the account, its tenant and its roles, but
authorization does not trust the roles written in it: for an account from the database they are read
again on every request, so removing the admin role or disabling the account takes effect at once.
Customer, menu-management, user, role and enquiry routes accept only administrators; menu and
enquiry reads and writes are limited to the token's tenant, and the customer routes (a table with no
tenant in its key) to administrators of the default tenant. Signing out revokes the token at once,
and the failed-login counts behind the lockout are kept too, both in the Users table (see
``auth_state.py``), so a restart of the server forgets neither. A token also expires on its own
after ``AUTH_TOKEN_TTL_MINUTES``.
"""
import base64
import hashlib
import hmac
import logging
import secrets
import threading
import time
from dataclasses import dataclass, replace
from functools import lru_cache
from typing import Callable, Optional

import jwt
from fastapi import Header, HTTPException

import auth_state
import config
from database import AWSError
from models import MIN_PASSWORD_LENGTH, ROLE_ADMIN, ROLE_USER  # noqa: F401 - shared with the accounts code

logger = logging.getLogger(__name__)

_ALGORITHM = "HS256"
_ITERATIONS = 600_000
MIN_SECRET_LENGTH = 32

# Wrong passwords per username: too many and that username waits before trying again. Counted here
# (fast, and the only record if DynamoDB cannot be reached) and in the Users table (survives restarts).
MAX_FAILURES = 5
LOCKOUT_SECONDS = 300
_MAX_TRACKED_NAMES = 1000  # made-up usernames must not grow memory without limit
_failures: dict[str, list[float]] = {}
_failures_lock = threading.Lock()

# Tokens revoked by signing out: token id -> when the token would have expired anyway. The Users table
# also remembers them, which is what makes a sign-out outlive a restart.
_revoked: dict[str, float] = {}
_revoked_lock = threading.Lock()


@dataclass(frozen=True)
class Account:
    """Whoever a token belongs to. ``role`` is ``admin`` when the account holds the admin role."""

    username: str
    role: str
    tenant_id: str
    token_id: str = ""
    expires_at: float = 0.0
    name: str = ""
    user_id: str = ""        # empty for the bootstrap administrator, who is not in the database
    roles: tuple = ()
    issued_ms: int = 0       # when the token was made, to refuse tokens older than a deactivation
    email: str = ""          # read with the account on each request (empty for the bootstrap administrator)


# ------------------------------------------------------------------ passwords

def hash_password(password: str, *, iterations: Optional[int] = None) -> str:
    iterations = iterations or _ITERATIONS
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations)
    return "$".join(["pbkdf2_sha256", str(iterations),
                     base64.b64encode(salt).decode(), base64.b64encode(digest).decode()])


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, iterations, salt, digest = stored.split("$")
        if scheme != "pbkdf2_sha256":
            return False
        expected = base64.b64decode(digest)
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), base64.b64decode(salt), int(iterations))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(actual, expected)


# ------------------------------------------------------------------ tokens

def is_configured() -> bool:
    return bool(config.ADMIN_USERNAME and config.ADMIN_PASSWORD_HASH
                and config.AUTH_SECRET and len(config.AUTH_SECRET) >= MIN_SECRET_LENGTH)


def issue_token(account: Account) -> tuple[str, int]:
    """Returns (token, seconds until it expires)."""
    lifetime = config.AUTH_TOKEN_TTL_MINUTES * 60
    now = int(time.time())
    claims = {"sub": account.username, "role": account.role, "tenant_id": account.tenant_id,
              "name": account.name, "uid": account.user_id, "roles": list(account.roles),
              "jti": secrets.token_hex(12), "iat": now, "iatms": int(time.time() * 1000), "exp": now + lifetime}
    return jwt.encode(claims, config.AUTH_SECRET, algorithm=_ALGORITHM), lifetime


def _is_revoked(token_id: str, expires_at: float = 0.0) -> bool:
    """Was this token signed out? Asks memory first, then the Users table (which also knows about
    sign-outs from before the last restart). A token that cannot be checked is refused, not trusted."""
    now = time.time()
    with _revoked_lock:
        for known in [t for t, expires in _revoked.items() if expires < now]:
            del _revoked[known]  # an expired token is refused anyway; forget it
        if token_id in _revoked:
            return True
    try:
        revoked = auth_state.is_token_revoked(token_id)
    except AWSError:
        logger.error("Could not check whether a token was signed out.", exc_info=True)
        raise HTTPException(status_code=503, detail="Could not check your sign-in right now. Please try again.") from None
    if revoked:
        with _revoked_lock:
            _revoked[token_id] = expires_at  # no need to ask again
    return revoked


def revoke(account: Account) -> None:
    """Refuse this account's token from now on (sign out), for good: it is stored, not just remembered."""
    if account.token_id:
        with _revoked_lock:
            _revoked[account.token_id] = account.expires_at
        try:
            auth_state.revoke_token(account.token_id, account.expires_at)
        except AWSError:
            # Still signed out while this server runs; only a restart could undo it.
            logger.error("Could not store a sign-out; it lasts until the server restarts.", exc_info=True)


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(status_code=401, detail=detail, headers={"WWW-Authenticate": "Bearer"})


def _read_token(token: str) -> Account:
    if not is_configured():
        raise HTTPException(status_code=503, detail="Admin sign-in is not set up. Run set_admin.py.")
    try:
        claims = jwt.decode(token, config.AUTH_SECRET, algorithms=[_ALGORITHM],
                            options={"require": ["exp", "sub", "role", "tenant_id"]})
    except jwt.ExpiredSignatureError:
        raise _unauthorized("Your session has expired. Please sign in again.") from None
    except jwt.InvalidTokenError:
        raise _unauthorized("Invalid sign-in token. Please sign in again.") from None
    token_id = str(claims.get("jti", ""))
    if token_id and _is_revoked(token_id, float(claims["exp"])):
        raise _unauthorized("You have signed out. Please sign in again.")
    return Account(claims["sub"], str(claims["role"]), str(claims["tenant_id"]), token_id,
                   float(claims["exp"]), str(claims.get("name", "")), str(claims.get("uid", "")),
                   tuple(str(r) for r in claims.get("roles", []) if isinstance(r, str)),
                   int(claims.get("iatms") or int(claims.get("iat") or 0) * 1000))


def _bearer(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise _unauthorized("Authorization must be 'Bearer <token>'.")
    return token.strip()


def _resolve(authorization: Optional[str]) -> Optional[Account]:
    """The signed-in account, or None without a token. A bad token is refused, not ignored."""
    token = _bearer(authorization)
    if not token:
        return None
    account = _read_token(token)
    if account.role not in (ROLE_ADMIN, ROLE_USER):  # a token of any other, unknown role is no account
        raise HTTPException(status_code=403, detail="This sign-in cannot be used here.")
    if account.user_id:
        import user_service  # here, not at the top: it needs this module to hash passwords

        live = user_service.live_account(account.user_id)  # one read of the account, one of its roles
        if live is None or live[0].get("status", "active") != "active":
            raise _unauthorized("This account is no longer available. Please sign in again.")
        user, held = live
        if account.issued_ms < int(user.get("tokens_valid_after", 0)):
            raise _unauthorized("This account was deactivated, so your sign-in ended. Please sign in again.")
        roles = tuple(held) or (ROLE_USER,)
        account = replace(account, role=ROLE_ADMIN if ROLE_ADMIN in roles else ROLE_USER, roles=roles,
                          email=str(user.get("email", "")))
    return account


def optional_admin(authorization: Optional[str] = Header(default=None)) -> Optional[Account]:
    """The signed-in administrator, or None for a visitor (a regular user is a visitor here)."""
    account = _resolve(authorization)
    return account if account and account.role == ROLE_ADMIN else None


def require_admin(authorization: Optional[str] = Header(default=None)) -> Account:
    account = _resolve(authorization)
    if account is None:
        raise _unauthorized("Sign in as an administrator to do this.")
    if account.role != ROLE_ADMIN:
        raise HTTPException(status_code=403, detail="Only administrators can do this.")
    return account


def require_customer_admin(authorization: Optional[str] = Header(default=None)) -> Account:
    """An administrator of the default tenant: the only one who may use the customer routes.

    The Customers table has no tenant key (one flat set of customers), so it is single-tenant by
    design: the customers belong to the default tenant's business. Without this check an
    administrator of any other tenant, whose token is valid everywhere else, could read and change
    them. Menus and enquiries are different: they carry the tenant in their key and are filtered by it.
    """
    account = require_admin(authorization)
    if account.tenant_id != config.DEFAULT_TENANT_ID:
        raise HTTPException(status_code=403, detail="Customers are not available to this tenant.")
    return account


def require_account(authorization: Optional[str] = Header(default=None)) -> Account:
    """Anybody signed in, administrator or regular user (for signing out and asking who you are)."""
    account = _resolve(authorization)
    if account is None:
        raise _unauthorized("Sign in to do this.")
    return account


# ------------------------------------------------------------------ login

def _wait_after(ages: list[float]) -> int:
    """Seconds left to wait given how long ago (oldest first) each recent wrong password was; 0 if none."""
    return int(LOCKOUT_SECONDS - ages[0]) + 1 if len(ages) >= MAX_FAILURES else 0


def _lockout(key: str) -> int:
    """Seconds this name must wait before trying again (0 when it may try).

    The wait is the longer of what memory and the Users table say. If the table cannot be read the
    memory count alone decides, so the lockout is never weaker than it was.
    """
    now = time.monotonic()
    with _failures_lock:
        recent = [t for t in _failures.get(key, []) if now - t < LOCKOUT_SECONDS]
    wait = _wait_after([now - t for t in recent])
    stored: list[float] = []
    try:
        stored = auth_state.recent_failures(key, LOCKOUT_SECONDS)
    except AWSError:
        logger.warning("Could not read stored failed logins; using this server's count.", exc_info=True)
    wall = time.time()
    return max(wait, _wait_after([wall - t for t in stored]))


def _refuse(key: str) -> HTTPException:
    """The 429 for a name that has used up its tries."""
    wait = max(_lockout(key), 1)
    return HTTPException(status_code=429, detail=f"Too many failed attempts. Try again in {wait} seconds.",
                         headers={"Retry-After": str(wait)})


def _reserve_attempt(key: str) -> None:
    """Take one of this name's tries *before* the (slow) password check, or raise 429 when none is left.

    Counting a wrong password only after the check let every attempt that arrived while earlier ones
    were still hashing through, so a burst of parallel guesses was not limited to ``MAX_FAILURES``.
    A try is now counted as a failure the moment it starts, under the lock, and ``_release_attempts``
    wipes the count when the password turns out to be right. At most ``MAX_FAILURES`` checks can
    therefore be running or have failed within the window, however many requests arrive together.
    """
    now = time.monotonic()
    with _failures_lock:
        if len(_failures) > _MAX_TRACKED_NAMES:
            for name in [n for n, times in _failures.items() if not any(now - t < LOCKOUT_SECONDS for t in times)]:
                del _failures[name]
        recent = [t for t in _failures.get(key, []) if now - t < LOCKOUT_SECONDS]
        taken = len(recent) < MAX_FAILURES
        if taken:
            recent.append(now)
        _failures[key] = recent
    if not taken:
        raise _refuse(key)
    try:
        stored_ok = auth_state.record_failure(key, LOCKOUT_SECONDS, MAX_FAILURES)
    except AWSError:
        logger.warning("Could not store a failed login; it counts in memory only.", exc_info=True)
        return
    if not stored_ok:  # the Users table holds more tries than memory does (restart, other process)
        with _failures_lock:
            if now in _failures.get(key, []):
                _failures[key].remove(now)
        raise _refuse(key)


def _release_attempts(key: str) -> None:
    """The password was right: forget this name's failures and in-flight tries, in memory and stored."""
    with _failures_lock:
        _failures.pop(key, None)
    try:
        auth_state.clear_failures(key)
    except AWSError:
        logger.warning("Could not clear stored failed logins.", exc_info=True)


def _lockout_key(username: str, user: Optional[dict]) -> str:
    """What the tries are counted under: the account itself, so ``alice`` and ``alice@example.com``
    share one budget instead of getting one each. The administrator of the environment is counted under
    its own name; anything that matches no account under the typed text (lowercased), so a made-up
    name locks out like a real one and the 429 gives nothing away. The prefixes keep the three apart."""
    if user:
        return "uid:" + user["user_id"]
    return "name:" + username.strip().lower()


@lru_cache(maxsize=1)
def _decoy_hash() -> str:
    """A hash nobody can match, checked when the person does not exist, so timing gives nothing away."""
    return hash_password(secrets.token_urlsafe(16))


def login(username: str, password: str, find_user: Optional[Callable[[str], Optional[dict]]] = None,
          roles_of: Optional[Callable[[str], list]] = None) -> Account:
    """Check the credentials; raise 401 (wrong), 403 (disabled), 429 (too many tries) or 503 (not set up).

    The administrator's username is checked against the environment settings. Any other text is an
    account's username or email, looked up with ``find_user`` (returns the stored account or None);
    ``roles_of`` then says which roles that account holds.
    """
    if not is_configured():
        raise HTTPException(status_code=503, detail="Admin sign-in is not set up. Run set_admin.py.")
    is_admin = hmac.compare_digest(username.strip().encode(), config.ADMIN_USERNAME.encode())
    user = None if is_admin or not find_user else find_user(username.strip())
    key = _lockout_key(config.ADMIN_USERNAME if is_admin else username, user)
    _reserve_attempt(key)

    # exactly one password check either way, so a wrong username takes as long as a wrong password
    stored_hash = config.ADMIN_PASSWORD_HASH if is_admin else (user["password_hash"] if user else _decoy_hash())
    if not verify_password(password, stored_hash) or not (is_admin or user):
        raise _unauthorized("Incorrect username or password.")  # the try stays counted as a failure

    _release_attempts(key)
    if is_admin:
        return Account(config.ADMIN_USERNAME, ROLE_ADMIN, config.DEFAULT_TENANT_ID,
                       name=config.ADMIN_USERNAME, roles=(ROLE_ADMIN,))
    if user.get("status", "active") != "active":
        raise HTTPException(status_code=403, detail="This account is disabled.")
    roles = tuple(roles_of(user["user_id"])) if roles_of else ()
    roles = roles or (ROLE_USER,)
    return Account(user["username"], ROLE_ADMIN if ROLE_ADMIN in roles else ROLE_USER,
                   user.get("tenant_id", config.DEFAULT_TENANT_ID), name=user["username"],
                   user_id=user["user_id"], roles=roles)


def forget_failed_logins(user_id: str) -> None:
    """Start an account's failed-login count over (after its owner proved who they are by resetting the password)."""
    _release_attempts("uid:" + user_id)


def reset_failures() -> None:
    """Forget the in-memory failed logins and revoked tokens, as a restart does (used by tests).
    What is stored in the Users table stays: that is the point of storing it."""
    with _failures_lock:
        _failures.clear()
    with _revoked_lock:
        _revoked.clear()
