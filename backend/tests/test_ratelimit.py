"""The enquiry and register limits are counted in DynamoDB, so a restart cannot reset them."""
import hashlib
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from botocore.exceptions import ClientError

import config
import database
import main
import ratelimit
from ratelimit import RateLimit, StoredRateLimit


def restart_of(limit: StoredRateLimit) -> StoredRateLimit:
    """A new server process: same settings, nothing in memory."""
    return StoredRateLimit(limit.kind, limit.limit, limit.seconds)


def stored_items():
    return [i for i in database.get_dynamodb().Table(config.USERS_TABLE).scan_all() if i.get("item_type") == "ratelimit"]


# ------------------------------------------------------------------ the limits themselves

def test_the_existing_limits_are_unchanged():
    assert (main._register_limit.limit, main._register_limit.seconds) == (10, 600)
    assert (main._enquiry_limit.limit, main._enquiry_limit.seconds) == (20, 600)
    assert isinstance(main._register_limit, StoredRateLimit) and isinstance(main._enquiry_limit, StoredRateLimit)


def test_it_allows_the_limit_and_then_refuses(resources):
    limit = StoredRateLimit("t", 3, 600)
    assert [limit.allow("1.2.3.4") for _ in range(5)] == [True, True, True, False, False]


def test_each_computer_and_each_kind_has_its_own_count(resources):
    a, b = StoredRateLimit("a", 2, 600), StoredRateLimit("b", 2, 600)
    assert a.allow("x") and a.allow("x") and not a.allow("x")
    assert a.allow("y")  # another computer
    assert b.allow("x")  # another form


def test_the_in_memory_limiter_still_works_as_before():
    limit = RateLimit(2, 600)
    assert [limit.allow("k") for _ in range(3)] == [True, True, False]
    limit.reset()
    assert limit.allow("k")


# ------------------------------------------------------------------ giving a place back

def test_a_place_can_be_given_back_in_memory():
    limit = RateLimit(1, 600)
    assert limit.allow("k") and not limit.allow("k")
    limit.release("k")
    assert limit.allow("k") and not limit.allow("k")  # one place back, not more
    limit.release("never-seen")  # nothing counted: nothing to give back


def test_a_stored_place_can_be_given_back(resources):
    limit = StoredRateLimit("t", 2, 600)
    assert limit.allow("k") and limit.allow("k") and not limit.allow("k")
    limit.release("k")
    assert limit.allow("k") and not limit.allow("k")  # exactly one place came back
    assert restart_of(limit).allow("k") is False  # and it was the stored count that changed


def test_giving_back_with_nothing_counted_changes_nothing(resources):
    limit = StoredRateLimit("t", 1, 600)
    limit.release("k")
    assert stored_items() == []
    assert limit.allow("k") and not limit.allow("k")  # the allowance did not grow


def test_giving_back_keeps_the_other_events_and_the_expiry(resources):
    limit = StoredRateLimit("t", 5, 600)
    for _ in range(3):
        limit.allow("k")
    (before,) = stored_items()
    limit.release("k")
    (after,) = stored_items()
    assert sorted(after["events"]) == sorted(before["events"])[:2]
    assert after["ttl"] == before["ttl"] and after["version"] == before["version"] + 1


def test_giving_back_never_goes_below_zero_events(resources):
    limit = StoredRateLimit("t", 1, 600)
    limit.allow("k")
    limit.release("k")
    limit.release("k")
    assert limit.allow("k") and not limit.allow("k")


def test_giving_back_falls_back_to_memory_when_the_table_cannot_be_used(resources, monkeypatch):
    limit = StoredRateLimit("t", 1, 600)
    broken = ClientError({"Error": {"Code": "InternalServerError", "Message": "down"}}, "GetItem")
    monkeypatch.setattr(limit, "_stored_allow", lambda key: (_ for _ in ()).throw(broken))
    monkeypatch.setattr(limit, "_stored_release", lambda key: (_ for _ in ()).throw(broken))
    assert limit.allow("k") and not limit.allow("k")  # counted in memory
    limit.release("k")
    assert limit.allow("k")


# ------------------------------------------------------------------ persistence

def test_a_restart_does_not_reset_the_count(resources):
    first = StoredRateLimit("t", 3, 600)
    assert [first.allow("1.2.3.4") for _ in range(3)] == [True] * 3
    assert restart_of(first).allow("1.2.3.4") is False


def test_a_partly_used_allowance_carries_over_a_restart(resources):
    first = StoredRateLimit("t", 3, 600)
    first.allow("k")
    first.allow("k")
    second = restart_of(first)
    assert second.allow("k") is True and second.allow("k") is False


def test_reset_forgets_memory_only_not_the_stored_count(resources):
    limit = StoredRateLimit("t", 1, 600)
    assert limit.allow("k") and not limit.allow("k")
    limit.reset()
    assert not limit.allow("k")


def test_the_stored_item_holds_no_address_and_expires(resources):
    StoredRateLimit("enquiry", 5, 600).allow("203.0.113.77")
    (item,) = stored_items()
    assert item["user_id"] == "ratelimit#enquiry#" + hashlib.sha256(b"203.0.113.77").hexdigest()
    assert "203.0.113.77" not in str(item)
    now = time.time()
    assert now < item["ttl"] <= now + 601 and len(item["events"]) == 1 and item["version"] == 1


def test_stored_counts_are_not_listed_as_accounts(local_client, resources, admin_headers):
    StoredRateLimit("t", 1, 600).allow("k")
    assert local_client.get("/api/users", headers=admin_headers).json() == []


# ------------------------------------------------------------------ expiry

def test_the_allowance_comes_back_when_the_window_has_passed(resources, monkeypatch):
    limit = StoredRateLimit("t", 2, 600)
    assert limit.allow("k") and limit.allow("k") and not limit.allow("k")
    later = time.time() + 601
    monkeypatch.setattr(ratelimit.time, "time", lambda: later)
    assert limit.allow("k") and limit.allow("k") and not limit.allow("k")


def test_only_events_inside_the_window_count(resources, monkeypatch):
    limit = StoredRateLimit("t", 2, 600)
    start = time.time()
    assert limit.allow("k")                                   # at 0 s
    monkeypatch.setattr(ratelimit.time, "time", lambda: start + 400)
    assert limit.allow("k") and not limit.allow("k")           # at 400 s: two in the window
    monkeypatch.setattr(ratelimit.time, "time", lambda: start + 700)
    assert limit.allow("k") and not limit.allow("k")           # the 0 s one has expired, the 400 s one has not


# ------------------------------------------------------------------ concurrency

@pytest.fixture()
def atomic_writes(monkeypatch):
    """Make the mock AWS behave like DynamoDB for conditional writes.

    DynamoDB checks a write's condition and applies the write as one atomic step. Moto checks and then
    writes without a lock, so two threads can both pass the check (the test would then fail for a reason
    that exists only in the mock). Serialising the call gives DynamoDB's guarantee.
    """
    lock = threading.Lock()
    real = database.Table.put_item

    def put_item(self, *args, **kwargs):
        with lock:
            return real(self, *args, **kwargs)
    monkeypatch.setattr(database.Table, "put_item", put_item)


def test_simultaneous_requests_cannot_exceed_the_limit(resources, atomic_writes):
    limit = StoredRateLimit("t", 10, 600)
    start = threading.Barrier(40)

    def hit(_):
        start.wait()
        return limit.allow("one-computer")

    with ThreadPoolExecutor(40) as pool:
        results = list(pool.map(hit, range(40)))
    assert results.count(True) == 10 and results.count(False) == 30
    (item,) = stored_items()
    assert len(item["events"]) == 10


def test_two_server_processes_share_one_count(resources, atomic_writes):
    one, two = StoredRateLimit("t", 6, 600), StoredRateLimit("t", 6, 600)
    start = threading.Barrier(2)

    def run(limit):
        start.wait()
        return [limit.allow("k") for _ in range(6)]

    with ThreadPoolExecutor(2) as pool:
        both = list(pool.map(run, (one, two)))
    assert sum(r.count(True) for r in both) == 6


# ------------------------------------------------------------------ DynamoDB failing

def broken(*_args, **_kw):
    raise ClientError({"Error": {"Code": "ProvisionedThroughputExceededException", "Message": "busy"}}, "GetItem")


def test_when_dynamodb_fails_the_in_memory_count_still_limits(resources, monkeypatch):
    limit = StoredRateLimit("t", 3, 600)
    monkeypatch.setattr(database.Table, "get_item", broken)
    assert [limit.allow("k") for _ in range(5)] == [True, True, True, False, False]  # never unlimited, never an error


def test_without_the_users_table_the_in_memory_count_limits():
    limit = StoredRateLimit("t", 2, 600)
    assert [limit.allow("k") for _ in range(3)] == [True, True, False]


def test_a_failure_while_writing_also_falls_back_to_memory(resources, monkeypatch):
    limit = StoredRateLimit("t", 2, 600)

    def refuse(self, *a, **k):
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "PutItem")
    monkeypatch.setattr(database.Table, "put_item", refuse)
    assert [limit.allow("k") for _ in range(3)] == [True, True, False]


def test_a_flood_that_keeps_changing_the_count_is_refused_not_let_through(resources, monkeypatch):
    limit = StoredRateLimit("t", 5, 600)

    def always_beaten(self, *a, **k):
        raise ClientError({"Error": {"Code": "ConditionalCheckFailedException", "Message": "changed"}}, "PutItem")
    monkeypatch.setattr(database.Table, "put_item", always_beaten)
    monkeypatch.setattr(ratelimit.time, "sleep", lambda _s: None)
    assert limit.allow("k") is False


# ------------------------------------------------------------------ the real forms

ENQUIRY = {"kind": "quote", "name": "Ravi", "email": "ravi@example.com", "phone": "9990364345", "service": "car",
           "destination": "Dehradun", "message": "Airport pickup for six people", "website": "bot"}


def burn(client, path, payload, times):
    return [client.post(path, json=payload).status_code for _ in range(times)]


def test_the_enquiry_limit_survives_a_restart(local_client, resources):
    payload = ENQUIRY
    # the hidden field makes the server pretend and store nothing, but the limit is counted first
    assert burn(local_client, "/api/inquiries", payload, 20) == [201] * 20
    assert local_client.post("/api/inquiries", json=payload).status_code == 429
    main._enquiry_limit = restart_of(main._enquiry_limit)  # a new server process (a test fixture undoes this)
    r = local_client.post("/api/inquiries", json=payload)
    assert r.status_code == 429 and r.headers["retry-after"] == "600"


def test_the_register_limit_survives_a_restart(local_client, resources):
    payload = {"username": "bot", "email": "bot@example.com", "password": "correct horse battery", "website": "bot"}
    assert burn(local_client, "/api/auth/register", payload, 10) == [201] * 10
    assert local_client.post("/api/auth/register", json=payload).status_code == 429
    main._register_limit = restart_of(main._register_limit)
    assert local_client.post("/api/auth/register", json=payload).status_code == 429


def test_a_limit_hit_by_one_form_does_not_block_the_other(local_client, resources):
    payload = {"username": "bot", "email": "bot@example.com", "password": "correct horse battery", "website": "bot"}
    burn(local_client, "/api/auth/register", payload, 11)
    enquiry = ENQUIRY
    assert local_client.post("/api/inquiries", json=enquiry).status_code == 201


@pytest.fixture(autouse=True)
def fresh_limits():
    saved = main._register_limit, main._enquiry_limit
    yield
    main._register_limit, main._enquiry_limit = saved
