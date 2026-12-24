"""Forgot Password: one-time codes by email, then a new password.

Three steps, each one call (see reset_api.py):

  1. ``send_code``      a 6-digit code is made and emailed to the account's address;
  2. ``verify_code``    the code is checked, and a one-time *reset token* is handed back;
  3. ``reset_password`` the token and the new password change the account's password.

Where it is kept (no new table)
-------------------------------
One small item per account in the Users table, next to the accounts and the sign-in bookkeeping:

  user_id      ``pwreset#<user id>``        (so an account has at most one reset going; asking for a
                                             new code replaces the old code and any token with it)
  item_type    ``password_reset``
  code_salt, code_hash    the code is never stored: only a keyed hash of it (HMAC-SHA256 with
                          the server's AUTH_SECRET, which is not in the table, so a copy of the
                          table alone cannot be used to find the six digits)
  attempts     wrong-or-right tries made with this code (at most ``MAX_ATTEMPTS``)
  expires_at   when the code stops working (``CODE_TTL_SECONDS`` after it was made)
  token_hash, token_expires_at   after step 2: a keyed hash of the reset token, and its expiry
  ttl          epoch seconds after which DynamoDB's time-to-live setting deletes the item by itself;
               expired items are also refused when read, because deletion can lag

Rules this code enforces
------------------------
* A code is 6 digits from ``secrets`` (cryptographically secure), valid 5 minutes, one use.
* At most ``MAX_ATTEMPTS`` tries per code. The count is raised by one atomic conditional write *before*
  the code is compared, so parallel guesses cannot get more tries than that.
* Once the code is right it is removed from the item in the same conditional write that stores the
  token, so it cannot be used again (replay), and two simultaneous correct tries cannot both succeed.
* Every way step 2 or 3 can fail gives the caller the same ``InvalidCodeError`` / ``InvalidResetError``:
  an unknown email, a disabled account, a wrong, expired, used or locked-out code all look alike.
* The token is bound to the account's item, so a token (or code) of one account is useless for another.
* A password change also ends every sign-in the account had (``tokens_valid_after``) and starts its
  failed-login count over.
"""
import hashlib
import hmac
import logging
import secrets
import time
from typing import Optional

from botocore.exceptions import BotoCoreError, ClientError

import auth
import config
import email_service
import user_service
from database import AWSError, get_dynamodb, raise_aws_error
from models import password_problem

logger = logging.getLogger(__name__)

CODE_TTL_SECONDS = 300       # a code works for 5 minutes
TOKEN_TTL_SECONDS = 600      # after the code is right, the new password may be set for 10 minutes
RESEND_AFTER_SECONDS = 60    # another code may be asked for after this
MAX_ATTEMPTS = 5             # tries per code
_KEEP_AFTER_EXPIRY = 3600    # DynamoDB may delete the item this long after it stopped working
ITEM_TYPE = "password_reset"


class ResetNotSetUpError(AWSError):
    """Sign-in or email is not configured on this server."""


class InvalidCodeError(AWSError):
    """The code is wrong, expired, used up, or there is no such account: deliberately not said which."""


class InvalidResetError(AWSError):
    """The reset token is wrong, expired or already used (or there is no such account)."""


class WeakPasswordError(AWSError):
    """The new password does not meet the rules; the message says what to change."""


def _now() -> int:
    return int(time.time())


def _table():
    return get_dynamodb().Table(config.USERS_TABLE)


def _code_of(exc: Exception) -> str:
    return exc.response.get("Error", {}).get("Code", "") if isinstance(exc, ClientError) else ""


def _key(user_id: str) -> dict:
    return {"user_id": f"pwreset#{user_id}"}


def _mac(purpose: str, *parts: str) -> str:
    """A keyed hash. The key (AUTH_SECRET) lives in the environment, never in the table."""
    if not config.AUTH_SECRET:
        raise ResetNotSetUpError("Sign-in is not set up on this server.")
    return hmac.new(config.AUTH_SECRET.encode(), "\x1f".join((purpose, *parts)).encode(), hashlib.sha256).hexdigest()


def _same(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode(), b.encode())


def ready() -> None:
    """Raise ResetNotSetUpError unless a code can be made and mailed."""
    if not auth.is_configured():
        raise ResetNotSetUpError("Sign-in is not set up on this server.")
    if not email_service.is_configured():
        raise ResetNotSetUpError("Password reset by email is not set up on this server yet.")


def find_active_user(email: str) -> Optional[dict]:
    """The enabled account with this email, or None. (A disabled account cannot reset: it cannot sign in.)"""
    user = user_service.find_by_identifier(email.strip().lower())
    return user if user and user.get("status", "active") == "active" else None


def decoy_read() -> None:
    """Read an item that is not there: an unknown email then takes about as long as a known one."""
    try:
        _table().get_item(Key=_key("decoy"), ConsistentRead=True)
    except (ClientError, BotoCoreError):
        pass


# ------------------------------------------------------------------ step 1: the code

def send_code(user: dict) -> None:
    """Make a new code for this account (replacing any earlier one) and email it.

    It does not return until Amazon SES has accepted the message, so the caller can tell the person the
    truth. If the email cannot be sent, ``email_service.EmailError`` is raised and the code that nobody
    received is removed again; if the code cannot be stored, an ``AWSError`` is raised."""
    code = f"{secrets.randbelow(10 ** 6):06d}"
    salt = secrets.token_hex(8)
    now = _now()
    try:
        _table().put_item(Item={
            **_key(user["user_id"]), "item_type": ITEM_TYPE, "code_salt": salt,
            "code_hash": _mac("code", user["user_id"], salt, code), "attempts": 0,
            "created_at": now, "expires_at": now + CODE_TTL_SECONDS, "ttl": now + CODE_TTL_SECONDS + _KEEP_AFTER_EXPIRY,
        })
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "password reset")
    try:
        email_service.send_reset_code(user["email"], code, CODE_TTL_SECONDS // 60)
    except email_service.EmailError:
        try:
            _table().delete_item(Key=_key(user["user_id"]))
        except (ClientError, BotoCoreError):
            logger.warning("An unsent password-reset code could not be removed.", exc_info=True)
        raise


# ------------------------------------------------------------------ step 2: check the code

def verify_code(email: str, code: str) -> str:
    """Check a code; return the reset token. Raises InvalidCodeError (always the same, whatever the reason)."""
    user = find_active_user(email)
    if user is None:
        _mac("code", "-", "-", code)  # about the same work as for an account that exists
        decoy_read()
        raise InvalidCodeError()
    now = _now()
    try:
        # One more try is used up first, atomically, and only while there are tries left and the code is
        # alive. Parallel guesses therefore cannot exceed MAX_ATTEMPTS.
        item = _table().update_item(
            Key=_key(user["user_id"]), UpdateExpression="ADD #a :one",
            ConditionExpression="attribute_exists(#h) AND #a < :max AND #e > :now",
            ExpressionAttributeNames={"#a": "attempts", "#h": "code_hash", "#e": "expires_at"},
            ExpressionAttributeValues={":one": 1, ":max": MAX_ATTEMPTS, ":now": now}, ReturnValues="ALL_NEW")["Attributes"]
    except (ClientError, BotoCoreError) as exc:
        if _code_of(exc) == "ConditionalCheckFailedException":
            raise InvalidCodeError() from None  # no code, used, expired, or no tries left
        raise_aws_error(exc, "password reset")
    if not _same(_mac("code", user["user_id"], item["code_salt"], code), item["code_hash"]):
        raise InvalidCodeError()
    token = secrets.token_urlsafe(32)
    try:
        # The code is removed in the same write that stores the token: it can be used once, and when two
        # correct tries arrive together only one of them still finds the code to remove.
        _table().update_item(
            Key=_key(user["user_id"]), UpdateExpression="SET #th = :th, #te = :te, #ttl = :ttl REMOVE #h, #s",
            ConditionExpression="#h = :h",
            ExpressionAttributeNames={"#th": "token_hash", "#te": "token_expires_at", "#ttl": "ttl", "#h": "code_hash", "#s": "code_salt"},
            ExpressionAttributeValues={":th": _mac("token", user["user_id"], token), ":te": now + TOKEN_TTL_SECONDS,
                                       ":ttl": now + TOKEN_TTL_SECONDS + _KEEP_AFTER_EXPIRY, ":h": item["code_hash"]})
    except (ClientError, BotoCoreError) as exc:
        if _code_of(exc) == "ConditionalCheckFailedException":
            raise InvalidCodeError() from None
        raise_aws_error(exc, "password reset")
    return token


# ------------------------------------------------------------------ step 3: the new password

def reset_password(email: str, token: str, new_password: str) -> dict:
    """Set the new password. Raises InvalidResetError (token wrong, expired or used) or WeakPasswordError.
    Returns the account (without its hash) so the caller can say who was changed."""
    user = find_active_user(email)
    if user is None:
        _mac("token", "-", token)
        decoy_read()
        raise InvalidResetError()
    now = _now()
    # The token is looked at first, without using it up: only somebody who holds a valid token may be told
    # anything about the password (otherwise "too weak" for one email and "invalid" for another would show
    # which of them has an account).
    try:
        held = _table().get_item(Key=_key(user["user_id"]), ConsistentRead=True).get("Item") or {}
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "password reset")
    expected = _mac("token", user["user_id"], token)
    if not held.get("token_hash") or not _same(expected, held["token_hash"]) or int(held.get("token_expires_at", 0)) <= now:
        raise InvalidResetError()
    if problem := password_problem(new_password, user.get("email", ""), user.get("username", "")):
        # checked before the token is used up, so choosing a better password needs no new code
        raise WeakPasswordError(problem)
    try:
        # The token is used up first and can only be used up once. If the password write below fails, the
        # person asks for a new code: that is safer than a token that could be used twice.
        _table().update_item(
            Key=_key(user["user_id"]), UpdateExpression="REMOVE #th, #te",
            ConditionExpression="#th = :th AND #te > :now",
            ExpressionAttributeNames={"#th": "token_hash", "#te": "token_expires_at"},
            ExpressionAttributeValues={":th": _mac("token", user["user_id"], token), ":now": now})
    except (ClientError, BotoCoreError) as exc:
        if _code_of(exc) == "ConditionalCheckFailedException":
            raise InvalidResetError() from None
        raise_aws_error(exc, "password reset")
    try:
        _table().update_item(
            Key={"user_id": user["user_id"]},
            UpdateExpression="SET #p = :p, #u = :u, #a = :a",
            ConditionExpression="attribute_exists(user_id) AND item_type = :user",
            ExpressionAttributeNames={"#p": "password_hash", "#u": "updated_at", "#a": "tokens_valid_after"},
            ExpressionAttributeValues={":p": auth.hash_password(new_password), ":u": user_service._now(),
                                       ":a": int(time.time() * 1000), ":user": "user"})
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "password reset")
    try:
        _table().delete_item(Key=_key(user["user_id"]))
        auth.forget_failed_logins(user["user_id"])
    except (AWSError, ClientError, BotoCoreError):
        logger.warning("Could not tidy up after a password reset.", exc_info=True)  # the password did change
    return {k: v for k, v in user.items() if k != "password_hash"}


def send_changed_notice(user: dict) -> None:
    """Tell the account's owner that the password changed (so a stranger's reset does not go unseen)."""
    try:
        email_service.send_password_changed(user["email"])
    except AWSError:
        logger.warning("The password-changed notice could not be sent.", exc_info=True)
