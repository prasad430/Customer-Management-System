"""Sign-in state that has to outlive the server: signed-out tokens and failed-login counts.

Both used to live only in memory, so restarting the server made every signed-out token valid
again and gave a locked-out guesser a fresh set of tries. They are now also kept in the Users
table, as two kinds of small items next to the accounts (no new table):

  revoked#<token id>      item_type "revoked_token"   a token that was signed out
  lockout#<sha256 of key> item_type "lockout"         when each recent wrong password was tried

Neither holds a secret: a token id is a random label (the token itself is never stored), and the
name that was tried is stored only as a hash. Each item carries a ``ttl`` (epoch seconds) that
DynamoDB's time-to-live setting uses to delete it once it no longer matters (a revoked token is
refused anyway after it expires; a failure is forgotten after the lockout window). Expired items
are ignored when read, whether or not DynamoDB has deleted them yet, because deletion can lag.

When the Users table does not exist (accounts were never set up) there is nothing persisted and
every function here says so. Any other AWS problem is raised as ``AWSError`` for the caller to
decide: the sign-in check refuses (it cannot prove the token was not signed out), the lockout
falls back to its in-memory count.
"""
import hashlib
import logging
import random
import time
from typing import Optional

from boto3.dynamodb.conditions import Attr
from botocore.exceptions import BotoCoreError, ClientError

import config
from database import AWSError, get_dynamodb, raise_aws_error

logger = logging.getLogger(__name__)

REVOKED, LOCKOUT = "revoked_token", "lockout"
TTL_ATTRIBUTE = "ttl"
_RETRIES = 40                    # compare-and-set tries for one failed-login record
_KEEP_AFTER_EXPIRY = 60          # seconds a revoked token's item outlives the token (clock differences)
_warned_missing_table = False


def _table():
    return get_dynamodb().Table(config.USERS_TABLE)


def _missing(exc: Exception) -> bool:
    return isinstance(exc, ClientError) and exc.response.get("Error", {}).get("Code") == "ResourceNotFoundException"


def _code(exc: Exception) -> str:
    return exc.response.get("Error", {}).get("Code", "") if isinstance(exc, ClientError) else ""


def _no_table() -> None:
    global _warned_missing_table
    if not _warned_missing_table:
        _warned_missing_table = True
        logger.warning("The Users table does not exist, so sign-outs and failed logins are kept in memory only. "
                       "Run create_resources.py --auth.")


def _lockout_key(key: str) -> str:
    return "lockout#" + hashlib.sha256(key.encode()).hexdigest()


# ------------------------------------------------------------------ signed-out tokens

def revoke_token(token_id: str, expires_at: float) -> bool:
    """Remember that this token was signed out. Returns False when there is no table to remember it in."""
    item = {"user_id": f"revoked#{token_id}", "item_type": REVOKED,
            TTL_ATTRIBUTE: int(expires_at) + _KEEP_AFTER_EXPIRY}
    try:
        _table().put_item(Item=item)
    except (ClientError, BotoCoreError) as exc:
        if _missing(exc):
            _no_table()
            return False
        raise_aws_error(exc, "sign-out")
    return True


def is_token_revoked(token_id: str) -> bool:
    """Whether this token was signed out (by this or an earlier run of the server)."""
    try:
        item = _table().get_item(Key={"user_id": f"revoked#{token_id}"}, ConsistentRead=True).get("Item")
    except (ClientError, BotoCoreError) as exc:
        if _missing(exc):
            _no_table()
            return False
        raise_aws_error(exc, "sign-in check")
    return bool(item) and item.get("item_type") == REVOKED


# ------------------------------------------------------------------ failed logins

def recent_failures(key: str, window: int) -> list[float]:
    """Epoch seconds of this name's wrong passwords within the last ``window`` seconds, oldest first."""
    try:
        item = _table().get_item(Key={"user_id": _lockout_key(key)}, ConsistentRead=True).get("Item")
    except (ClientError, BotoCoreError) as exc:
        if _missing(exc):
            _no_table()
            return []
        raise_aws_error(exc, "login check")
    if not item or item.get("item_type") != LOCKOUT:
        return []
    now = time.time()
    return sorted(t for t in (int(ms) / 1000 for ms in item.get("failures", [])) if now - t < window)


def record_failure(key: str, window: int, limit: Optional[int] = None) -> bool:
    """Add one wrong (or about to be checked) password for this name; False when ``limit`` is already reached.

    It is a compare-and-set write, as in ``ratelimit.py``: the item is read, entries older than ``window``
    are dropped (so the list can never grow past ``limit`` or the number of tries in one window), and
    the new list is written only if nobody changed the item meanwhile (its ``version``). Two at once are
    therefore both counted, and with a ``limit`` they cannot both take the last place. With no table
    there is nothing to enforce, which counts as recorded. If the item keeps changing under us for a long
    time the answer is False, the safe side for a lockout.
    """
    item_key = {"user_id": _lockout_key(key)}
    try:
        for _ in range(_RETRIES):
            now = time.time()
            item = _table().get_item(Key=item_key, ConsistentRead=True).get("Item")
            stored = item.get("failures", []) if item and item.get("item_type") == LOCKOUT else []
            recent = [int(ms) for ms in stored if now - int(ms) / 1000 < window]
            if limit is not None and len(recent) >= limit:
                return False
            version = int(item["version"]) if item and "version" in item else None
            new = {**item_key, "item_type": LOCKOUT, "failures": recent + [int(now * 1000)],
                   "version": (version or 0) + 1, TTL_ATTRIBUTE: int(now) + window}
            unchanged = Attr("user_id").not_exists() if item is None else (
                Attr("version").eq(version) if version is not None else Attr("version").not_exists())
            try:
                _table().put_item(Item=new, ConditionExpression=unchanged)
                return True
            except ClientError as exc:
                if _code(exc) != "ConditionalCheckFailedException":
                    raise
                time.sleep(random.uniform(0, 0.01))  # somebody else just wrote: read again
    except (ClientError, BotoCoreError) as exc:
        if _missing(exc):
            _no_table()
            return True
        raise_aws_error(exc, "login record")
    return False


def clear_failures(key: str) -> None:
    """Forget this name's wrong passwords (after a correct one)."""
    try:
        _table().delete_item(Key={"user_id": _lockout_key(key)})
    except (ClientError, BotoCoreError) as exc:
        if _missing(exc):
            _no_table()
            return
        raise_aws_error(exc, "login record")


__all__ = ["AWSError", "revoke_token", "is_token_revoked", "recent_failures", "record_failure", "clear_failures"]
