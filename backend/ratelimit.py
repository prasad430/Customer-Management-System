"""How often something may happen from one computer (the public enquiry and register forms).

``RateLimit`` counts in memory. ``StoredRateLimit`` counts in the Users table, next to the sign-in
state of ``auth_state.py`` (no new table), so restarting the server cannot be used to start over and
several server processes share one count.

Each computer has one item, ``ratelimit#<kind>#<sha256 of its address>``, holding the times (in
milliseconds) of its recent allowed events, a ``version`` and a ``ttl`` after which DynamoDB's
time-to-live setting removes it. The address itself is not stored. An event is recorded with a
compare-and-set write: the item is read, the stale times are dropped, and the new list is written
only if nobody changed the item in between (its ``version`` is still the one that was read). Two
requests at the same moment therefore cannot both take the last place; the loser reads again.

If the table cannot be used (missing, or DynamoDB unreachable) the in-memory count decides, so the
limit is never lifted because the store is down, only forgotten on restart as before. If the item
keeps changing under a request for a long time (a flood from one address) the request is refused.
"""
import hashlib
import logging
import random
import threading
import time

from botocore.exceptions import BotoCoreError, ClientError
from boto3.dynamodb.conditions import Attr

import config
from database import get_dynamodb

logger = logging.getLogger(__name__)

ITEM_TYPE = "ratelimit"
_RETRIES = 40
_WARN_EVERY = 60  # seconds between log lines about an unusable table


class RateLimit:
    """Allows ``limit`` events per ``seconds`` for each key. Not shared between server processes."""

    def __init__(self, limit: int, seconds: int, max_keys: int = 1000):
        self.limit, self.seconds, self.max_keys = limit, seconds, max_keys
        self._events: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        """Count one event for ``key``; False when it has used up its allowance."""
        now = time.monotonic()
        with self._lock:
            if len(self._events) > self.max_keys:
                self._events = {k: v for k, v in self._events.items() if v and now - v[-1] < self.seconds}
            recent = [t for t in self._events.get(key, []) if now - t < self.seconds]
            if len(recent) >= self.limit:
                self._events[key] = recent
                return False
            self._events[key] = recent + [now]
            return True

    def release(self, key: str) -> None:
        """Give back the place the latest ``allow(key)`` took, because what it counted did not happen."""
        with self._lock:
            if self._events.get(key):
                self._events[key] = self._events[key][:-1]

    def reset(self) -> None:
        with self._lock:
            self._events.clear()


class StoredRateLimit:
    """The same limit, counted in the Users table so a restart does not reset it."""

    def __init__(self, kind: str, limit: int, seconds: int):
        self.kind, self.limit, self.seconds = kind, limit, seconds
        self._memory = RateLimit(limit, seconds)  # used only while the table cannot be
        self._last_warning = float("-inf")

    def _item_key(self, key: str) -> dict:
        return {"user_id": f"{ITEM_TYPE}#{self.kind}#{hashlib.sha256(key.encode()).hexdigest()}"}

    def _stored_allow(self, key: str) -> bool:
        table = get_dynamodb().Table(config.USERS_TABLE)
        item_key = self._item_key(key)
        window_ms = self.seconds * 1000
        for _ in range(_RETRIES):
            now_ms = int(time.time() * 1000)
            item = table.get_item(Key=item_key, ConsistentRead=True).get("Item")
            recent = [int(t) for t in (item or {}).get("events", []) if now_ms - int(t) < window_ms]
            if len(recent) >= self.limit:
                return False
            version = int(item["version"]) if item and "version" in item else None
            new = {**item_key, "item_type": ITEM_TYPE, "events": recent + [now_ms],
                   "version": (version or 0) + 1, "ttl": now_ms // 1000 + self.seconds}
            unchanged = Attr("user_id").not_exists() if item is None else (
                Attr("version").eq(version) if version is not None else Attr("version").not_exists())
            try:
                table.put_item(Item=new, ConditionExpression=unchanged)
                return True
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                    raise
                time.sleep(random.uniform(0, 0.01))  # somebody else just took a place: read again
        return False

    def _stored_release(self, key: str) -> None:
        table = get_dynamodb().Table(config.USERS_TABLE)
        item_key = self._item_key(key)
        for _ in range(_RETRIES):
            item = table.get_item(Key=item_key, ConsistentRead=True).get("Item")
            events = sorted(int(t) for t in (item or {}).get("events", []))
            if not events:
                return
            version = int(item["version"]) if "version" in item else None
            # the newest time goes; the rest, and the item's expiry, stay as they were
            kept = {**item_key, "item_type": ITEM_TYPE, "events": events[:-1], "version": (version or 0) + 1,
                    "ttl": int(item.get("ttl", time.time() + self.seconds))}
            unchanged = Attr("version").eq(version) if version is not None else Attr("version").not_exists()
            try:
                table.put_item(Item=kept, ConditionExpression=unchanged)
                return
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                    raise
                time.sleep(random.uniform(0, 0.01))

    def release(self, key: str) -> None:
        """Give back the place the latest ``allow(key)`` took, because what it counted did not happen
        (an email that could not be sent). Never makes a limit stricter: if the table cannot be used the
        in-memory count, which is what ``allow`` fell back to, gives the place back instead."""
        try:
            self._stored_release(key)
        except (ClientError, BotoCoreError):
            self._memory.release(key)

    def allow(self, key: str) -> bool:
        """Count one event for ``key``; False when it has used up its allowance."""
        try:
            return self._stored_allow(key)
        except (ClientError, BotoCoreError) as exc:
            missing = isinstance(exc, ClientError) and exc.response.get("Error", {}).get("Code") == "ResourceNotFoundException"
            if time.monotonic() - self._last_warning > _WARN_EVERY:  # not on every request during an outage
                self._last_warning = time.monotonic()
                logger.warning("The %s limit could not use the Users table (%s); counting in memory instead.",
                               self.kind, "table missing: run create_resources.py --auth" if missing else type(exc).__name__)
            return self._memory.allow(key)

    def reset(self) -> None:
        """Forget the in-memory count (the stored one is kept: that is its purpose)."""
        self._memory.reset()
