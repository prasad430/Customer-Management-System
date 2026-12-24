"""Regression tests from the code review: login lockout (parallel guesses, one budget per account)
and the stored failed-login list (compare-and-set, pruned, bounded)."""
import threading
import time

import pytest
from fastapi import HTTPException

import auth
import auth_state
import config
import database
import user_service
from conftest import ADMIN_PASSWORD, ADMIN_USER
from test_auth import login


@pytest.fixture
def one_aws_call_at_a_time(monkeypatch):
    """moto (the mock AWS) is not thread-safe: two conditional writes can both pass their check, which
    real DynamoDB never allows. Taking turns per AWS call keeps the compare-and-set races (the read and
    the write of different threads still interleave) but makes the mock's own check-and-write atomic."""
    from moto.core.botocore_stubber import BotocoreStubber

    real_call, turn = BotocoreStubber.__call__, threading.RLock()

    def serialised(self, *args, **kwargs):
        with turn:
            return real_call(self, *args, **kwargs)

    monkeypatch.setattr(BotocoreStubber, "__call__", serialised)


def failed(client, count, username):
    for _ in range(count):
        assert login(client, username=username, password="wrong").status_code == 401


def stored_lockouts():
    return [i for i in database.get_dynamodb().Table(config.USERS_TABLE).scan_all()
            if i["user_id"].startswith("lockout#")]


# ------------------------------------------------------------------ parallel guesses

def test_parallel_guesses_are_limited_to_the_allowed_number_of_checks(resources, one_aws_call_at_a_time, monkeypatch):
    """Failures used to be counted only after the slow password check, so every request that arrived
    while earlier ones were still hashing was checked too. Now a try is taken before the check."""
    checks, lock = [], threading.Lock()

    def slow_wrong(_password, _stored):
        with lock:
            checks.append(1)
        time.sleep(0.3)  # long enough for every thread to have arrived
        return False

    monkeypatch.setattr(auth, "verify_password", slow_wrong)
    outcomes = []

    def guess():
        try:
            auth.login("ghost", "guess", find_user=lambda _name: None)
            outcomes.append(200)
        except HTTPException as exc:
            outcomes.append(exc.status_code)

    threads = [threading.Thread(target=guess) for _ in range(25)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(checks) == auth.MAX_FAILURES
    assert sorted(outcomes) == [401] * auth.MAX_FAILURES + [429] * (25 - auth.MAX_FAILURES)


def test_parallel_guesses_at_the_administrator_are_limited_too(resources, one_aws_call_at_a_time, monkeypatch):
    checks = []
    real = auth.verify_password

    def counted(password, stored):
        checks.append(1)
        time.sleep(0.2)
        return real(password, stored)

    monkeypatch.setattr(auth, "verify_password", counted)
    codes = []

    def guess():
        try:
            auth.login(ADMIN_USER, "wrong")
        except HTTPException as exc:
            codes.append(exc.status_code)

    threads = [threading.Thread(target=guess) for _ in range(15)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len(checks) == auth.MAX_FAILURES and codes.count(429) == 15 - auth.MAX_FAILURES


def test_a_right_password_still_works_and_clears_the_count_it_reserved(local_client, resources):
    failed(local_client, auth.MAX_FAILURES - 1, ADMIN_USER)
    assert login(local_client).status_code == 200  # the last try is the right one
    assert not stored_lockouts() and auth._failures == {}
    failed(local_client, auth.MAX_FAILURES - 1, ADMIN_USER)
    assert login(local_client).status_code == 200


def test_a_refused_attempt_does_not_extend_the_lockout(local_client, resources):
    failed(local_client, auth.MAX_FAILURES, ADMIN_USER)
    first = login(local_client)
    assert first.status_code == 429
    for _ in range(5):
        assert login(local_client, password="wrong").status_code == 429
    assert len(stored_lockouts()[0]["failures"]) == auth.MAX_FAILURES
    assert int(login(local_client).headers["Retry-After"]) <= int(first.headers["Retry-After"])


def test_the_lockout_answer_has_a_positive_wait(local_client, resources):
    failed(local_client, auth.MAX_FAILURES, "nobody")
    r = login(local_client, username="nobody", password="x")
    assert r.status_code == 429 and int(r.headers["Retry-After"]) >= 1


# ------------------------------------------------------------------ one budget per account

def test_username_and_email_of_one_account_share_one_budget(local_client, make_user):
    make_user("asha")
    failed(local_client, 3, "asha")
    failed(local_client, 2, "asha@example.com")  # 5 in all, for one account
    r = login(local_client, username="asha", password="correct horse battery")
    assert r.status_code == 429
    r = login(local_client, username="ASHA@Example.com", password="correct horse battery")
    assert r.status_code == 429


def test_the_shared_budget_is_cleared_by_a_good_login_under_either_name(local_client, make_user):
    make_user("asha")
    failed(local_client, 2, "asha")
    failed(local_client, 2, "asha@example.com")
    assert login(local_client, username="asha@example.com", password="correct horse battery").status_code == 200
    failed(local_client, 4, "asha")  # a fresh count
    assert login(local_client, username="asha", password="correct horse battery").status_code == 200


def test_another_account_is_not_locked_by_the_first(local_client, make_user):
    make_user("asha")
    make_user("ravi")
    failed(local_client, auth.MAX_FAILURES, "asha")
    assert login(local_client, username="ravi", password="correct horse battery").status_code == 200


def test_names_that_match_no_account_are_counted_by_the_typed_text_only(local_client, resources):
    """No oracle: a made-up name and a made-up email are separate, and each locks like a real one."""
    failed(local_client, auth.MAX_FAILURES, "ghost")
    assert login(local_client, username="GHOST", password="x").status_code == 429
    assert login(local_client, username="ghost@example.com", password="x").status_code == 401


def test_the_administrator_is_counted_under_its_own_name(local_client, resources):
    failed(local_client, 3, ADMIN_USER)
    failed(local_client, 2, ADMIN_USER.upper())  # not the administrator's exact name, but the same budget
    assert login(local_client).status_code == 429


def test_the_lockout_key_is_the_account_not_the_text():
    user = {"user_id": "abc123"}
    assert auth._lockout_key("asha", user) == auth._lockout_key("asha@example.com", user) == "uid:abc123"
    assert auth._lockout_key("  Ghost ", None) == "name:ghost"
    assert auth._lockout_key("uid:abc123", None) != auth._lockout_key("asha", user)  # typing a key is no use


def test_an_unknown_name_still_costs_a_password_check(resources, monkeypatch):
    checked = []
    real = auth.verify_password
    monkeypatch.setattr(auth, "verify_password", lambda p, s: (checked.append(s), real(p, s))[1])
    with pytest.raises(HTTPException) as caught:
        auth.login("ghost", "x", find_user=lambda _n: None)
    assert caught.value.status_code == 401 and checked == [auth._decoy_hash()]


def test_a_disabled_account_with_the_right_password_is_403_and_leaves_no_failure_behind(local_client, make_user, admin_headers):
    user_id, _ = make_user("asha")
    failed(local_client, 2, "asha")
    user_service.set_status(user_id, "disabled")
    assert login(local_client, username="asha", password="correct horse battery").status_code == 403
    assert not stored_lockouts()


# ------------------------------------------------------------------ stored failed logins

def test_record_failure_drops_entries_older_than_the_window(resources):
    key = "somebody"
    table = database.get_dynamodb().Table(config.USERS_TABLE)
    old = int((time.time() - 3 * auth.LOCKOUT_SECONDS) * 1000)
    table.put_item(Item={"user_id": auth_state._lockout_key(key), "item_type": "lockout",
                         "failures": [old + n for n in range(200)], "ttl": int(time.time()) + 100})
    assert auth_state.record_failure(key, auth.LOCKOUT_SECONDS) is True
    assert len(stored_lockouts()[0]["failures"]) == 1  # the 200 stale ones are gone


def test_record_failure_never_stores_more_than_the_limit(resources):
    results = [auth_state.record_failure("k", 300, 3) for _ in range(6)]
    assert results == [True, True, True, False, False, False]
    assert len(stored_lockouts()[0]["failures"]) == 3
    assert len(auth_state.recent_failures("k", 300)) == 3


def test_record_failure_counts_every_one_of_several_at_once(resources, one_aws_call_at_a_time):
    threads = [threading.Thread(target=auth_state.record_failure, args=("busy", 300)) for _ in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len(auth_state.recent_failures("busy", 300)) == 8


def test_record_failure_adds_to_an_item_written_before_it_had_a_version(resources):
    table = database.get_dynamodb().Table(config.USERS_TABLE)
    now_ms = int(time.time() * 1000)
    table.put_item(Item={"user_id": auth_state._lockout_key("old"), "item_type": "lockout",
                         "failures": [now_ms - 1000], "ttl": int(time.time()) + 100})
    assert auth_state.record_failure("old", 300, 5) is True
    assert len(auth_state.recent_failures("old", 300)) == 2


def test_record_failure_without_the_table_is_a_quiet_yes():
    assert auth_state.record_failure("x", 300, 5) is True


def test_record_failure_reports_other_aws_problems(resources, monkeypatch):
    from botocore.exceptions import ClientError

    def refuse(*_a, **_k):
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "GetItem")
    monkeypatch.setattr(database.Table, "get_item", refuse)
    with pytest.raises(database.AWSError):
        auth_state.record_failure("x", 300, 5)
    # and a login still goes on with the memory count alone
    with pytest.raises(HTTPException) as caught:
        auth.login("ghost", "x", find_user=lambda _n: None)
    assert caught.value.status_code == 401


def test_the_admin_password_check_is_not_weakened(local_client, resources):
    assert login(local_client, password=ADMIN_PASSWORD).status_code == 200
    assert login(local_client, password=ADMIN_PASSWORD + "x").status_code == 401
