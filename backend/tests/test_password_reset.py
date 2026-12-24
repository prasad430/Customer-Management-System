"""Forgot Password: codes by email, one-time use, expiry, attempts, limits, and the password change.

Everything runs on the mock AWS (DynamoDB and SES). The code a test types is the one the mock SES was
asked to email: nothing is fixed in advance.
"""
import json
import logging
import re

import pytest

import config
import email_service
import reset_api
import reset_service
import user_service
from botocore.exceptions import ClientError
from conftest import ADMIN_PASSWORD, ADMIN_USER
from database import AWSError

BASE = "/api/auth/password-reset"
OLD = "correct horse battery"
NEW = "a brand new passphrase 42"
EMAIL = "asha@example.com"


class NoLimit:
    """Stands in for a limit that has no wait (to test the other limits without waiting a minute)."""

    def allow(self, key):
        return True

    def release(self, key):
        pass

    def reset(self):
        pass


@pytest.fixture()
def asha(make_user):
    user_id, headers = make_user("asha", EMAIL, OLD)
    return {"id": user_id, "headers": headers}


@pytest.fixture()
def no_wait(monkeypatch):
    monkeypatch.setattr(reset_api, "_request_cooldown", NoLimit())


def ask(client, email=EMAIL):
    return client.post(f"{BASE}/request", json={"email": email})


def verify(client, code, email=EMAIL):
    return client.post(f"{BASE}/verify", json={"email": email, "code": code})


def confirm(client, token, password=NEW, email=EMAIL, again=None):
    return client.post(f"{BASE}/confirm", json={"email": email, "reset_token": token, "new_password": password,
                                                "confirm_password": password if again is None else again})


def stored(user_id):
    return user_service._table(config.USERS_TABLE).get_item(Key={"user_id": f"pwreset#{user_id}"}, ConsistentRead=True).get("Item")


def sign_in(client, password, name="asha"):
    return client.post("/api/auth/login", json={"username": name, "password": password})


def to_token(client, mailbox):
    assert ask(client).status_code == 202
    r = verify(client, mailbox.code_for(EMAIL))
    assert r.status_code == 200, r.text
    return r.json()["reset_token"]


# ------------------------------------------------------------------ asking for a code

def test_registered_email_gets_a_six_digit_code(local_client, asha, mailbox):
    r = ask(local_client)
    assert r.status_code == 202
    assert r.json()["expires_in"] == 300 and r.json()["resend_after"] == 60
    assert r.headers["cache-control"] == "no-store"
    [message] = mailbox.to(EMAIL)
    assert re.fullmatch(r"\d{6}", mailbox.code_for(EMAIL))
    assert "5 minutes" in message.body and message.source == config.EMAIL_SENDER


def test_the_answer_is_the_same_for_an_email_nobody_registered(local_client, asha, mailbox):
    known = ask(local_client)
    unknown = ask(local_client, "nobody@example.com")
    assert (known.status_code, known.json()) == (unknown.status_code, unknown.json())
    assert mailbox.to("nobody@example.com") == []


def test_an_email_in_any_letter_case_finds_the_account(local_client, asha, mailbox):
    assert ask(local_client, "  ASHA@Example.COM ".strip()).status_code == 202
    assert mailbox.to(EMAIL)


def test_a_disabled_account_gets_nothing_and_cannot_tell(local_client, asha, mailbox):
    user_service.set_status(asha["id"], "disabled")
    assert ask(local_client).status_code == 202
    assert mailbox.to(EMAIL) == []


def test_the_code_is_stored_only_as_a_hash_that_expires(local_client, asha, mailbox):
    ask(local_client)
    code = mailbox.code_for(EMAIL)
    item = stored(asha["id"])
    assert item["item_type"] == "password_reset" and item["attempts"] == 0
    assert code not in json.dumps(item, default=str)
    assert len(item["code_hash"]) == 64 and item["code_hash"] != code
    assert item["expires_at"] - item["created_at"] == 300
    assert item["ttl"] > item["expires_at"]  # DynamoDB's time-to-live setting removes it later


def test_nothing_secret_reaches_the_log(local_client, asha, mailbox, caplog):
    with caplog.at_level(logging.DEBUG):
        ask(local_client)
        code = mailbox.code_for(EMAIL)
        token = verify(local_client, code).json()["reset_token"]
        confirm(local_client, token)
    logged = caplog.text  # every library, at DEBUG
    assert code not in logged and token not in logged and NEW not in logged
    ours = "\n".join(r.getMessage() for r in caplog.records if r.name.split(".")[0] in {"main", "reset_service", "email_service", "reset_api"})
    assert EMAIL not in ours  # (boto's own debug log of a DynamoDB lookup names the key it reads, as for every sign-in)


def test_a_bad_email_shape_is_refused_before_anything_happens(local_client, asha, mailbox):
    assert ask(local_client, "not-an-email").status_code == 422
    assert local_client.post(f"{BASE}/request", json={"email": EMAIL, "extra": 1}).status_code == 422
    assert mailbox.to(EMAIL) == []


def test_it_says_so_when_email_is_not_set_up(local_client, asha, monkeypatch):
    monkeypatch.setattr(config, "EMAIL_SENDER", None)
    assert ask(local_client).status_code == 503
    assert ask(local_client, "nobody@example.com").status_code == 503  # a fact about the server, not the email


def test_when_the_email_cannot_be_sent_it_says_so_and_keeps_no_code(local_client, asha, mailbox, monkeypatch, caplog):
    monkeypatch.setattr(config, "EMAIL_SENDER", "Nobody <not-verified@example.test>")  # SES refuses it
    with caplog.at_level(logging.ERROR):
        r = ask(local_client)
    # not "a code is on its way": nothing was sent, and the answer says that
    assert r.status_code == 503 and "could not send" in r.json()["detail"].lower()
    assert r.json()["detail"] != reset_api.REQUESTED and mailbox.to(EMAIL) == []
    assert "MessageRejected" not in r.text  # no provider detail for the visitor
    assert "MessageRejected" in caplog.text and EMAIL not in caplog.text  # the cause is in the server log
    assert stored(asha["id"]) is None or "code_hash" not in stored(asha["id"])  # a code nobody received is not kept


def test_a_failed_send_does_not_stop_the_next_try_from_working(local_client, asha, mailbox, monkeypatch, no_wait):
    real = config.EMAIL_SENDER
    monkeypatch.setattr(config, "EMAIL_SENDER", "Nobody <not-verified@example.test>")
    assert ask(local_client).status_code == 503
    monkeypatch.setattr(config, "EMAIL_SENDER", real)
    assert ask(local_client).status_code == 202
    assert verify(local_client, mailbox.code_for(EMAIL)).status_code == 200


def test_an_unknown_email_is_still_answered_as_before_when_sending_is_broken(local_client, asha, mailbox, monkeypatch):
    monkeypatch.setattr(config, "EMAIL_SENDER", "Nobody <not-verified@example.test>")
    assert ask(local_client, "nobody@example.com").status_code == 202  # nothing was to be sent


# ------------------------------------------------------------------ a send that fails gives the limits back

def refuse_ses(monkeypatch):
    monkeypatch.setattr(config, "EMAIL_SENDER", "Nobody <not-verified@example.test>")  # SES refuses it


def test_a_refused_send_does_not_start_the_one_minute_wait(local_client, asha, mailbox, monkeypatch):
    real = config.EMAIL_SENDER
    refuse_ses(monkeypatch)
    assert ask(local_client).status_code == 503
    monkeypatch.setattr(config, "EMAIL_SENDER", real)
    assert ask(local_client).status_code == 202  # at once: the failed try took no place
    assert verify(local_client, mailbox.code_for(EMAIL)).status_code == 200


def test_refused_sends_do_not_use_up_the_five_an_hour(local_client, asha, mailbox, monkeypatch, no_wait):
    real = config.EMAIL_SENDER
    refuse_ses(monkeypatch)
    assert [ask(local_client).status_code for _ in range(6)] == [503] * 6  # not 429 after the fifth
    monkeypatch.setattr(config, "EMAIL_SENDER", real)
    assert ask(local_client).status_code == 202


def test_sends_that_work_still_follow_the_wait_and_the_hourly_limit(local_client, asha, mailbox, monkeypatch):
    assert ask(local_client).status_code == 202
    assert ask(local_client).status_code == 429  # the one-minute wait after a code that was sent
    monkeypatch.setattr(reset_api, "_request_cooldown", NoLimit())
    assert [ask(local_client).status_code for _ in range(5)] == [202] * 4 + [429]  # 5 an hour in all


def test_a_failure_gives_back_only_the_one_emails_places(local_client, asha, make_user, mailbox, monkeypatch):
    make_user("ben", "ben@example.com", OLD)
    assert ask(local_client, "ben@example.com").status_code == 202
    refuse_ses(monkeypatch)
    assert ask(local_client).status_code == 503
    assert ask(local_client, "ben@example.com").status_code == 429  # ben's wait is his own and still stands


def test_the_per_computer_limit_keeps_counting_failures(local_client, asha, monkeypatch, no_wait):
    refuse_ses(monkeypatch)
    assert [ask(local_client).status_code for _ in range(11)] == [503] * 10 + [429]  # failing again and again is not free


# ------------------------------------------------------------------ Amazon SES timeouts

def test_ses_has_short_waits_and_the_other_services_keep_theirs(resources):
    import database
    ses = database.get_ses().meta.config
    assert (ses.connect_timeout, ses.read_timeout, ses.retries["total_max_attempts"]) == (3, 8, 2)
    for other in (database.get_dynamodb().client, database.get_s3()):
        shared = other.meta.config
        assert (shared.connect_timeout, shared.read_timeout, shared.retries["total_max_attempts"]) == (5, 20, 4)


def test_a_silent_ses_is_given_up_on_in_about_twenty_seconds(monkeypatch):
    """A real socket that accepts and never answers, reached with the client settings SES uses."""
    import socket
    import time

    import boto3
    from botocore.exceptions import BotoCoreError

    import database
    quiet = socket.socket()
    quiet.bind(("127.0.0.1", 0))
    quiet.listen(5)
    try:
        client = boto3.client("sesv2", region_name="ap-south-1", aws_access_key_id="x", aws_secret_access_key="x",
                              endpoint_url=f"http://127.0.0.1:{quiet.getsockname()[1]}", config=database._SES_CONFIG)
        started = time.monotonic()
        with pytest.raises(BotoCoreError):
            client.send_email(FromEmailAddress="a@example.com", Destination={"ToAddresses": ["b@example.com"]},
                              Content={"Simple": {"Subject": {"Data": "s"}, "Body": {"Text": {"Data": "t"}}}})
        assert time.monotonic() - started < 25  # the shared settings (20 s, 4 tries) would take about 80 s
    finally:
        quiet.close()


def test_an_unreachable_ses_gives_the_same_503_and_gives_the_places_back(local_client, asha, mailbox, monkeypatch, caplog):
    from botocore.exceptions import ConnectTimeoutError

    class Down:
        def send_email(self, **kwargs):
            raise ConnectTimeoutError(endpoint_url="https://email.ap-south-1.amazonaws.com")

    with monkeypatch.context() as down:
        down.setattr(email_service, "get_ses", lambda: Down())
        with caplog.at_level(logging.ERROR):
            r = ask(local_client)
    assert r.status_code == 503 and r.json()["detail"] == reset_api.NOT_SENT
    assert "could not be reached" in caplog.text and EMAIL not in caplog.text
    assert ask(local_client).status_code == 202  # the minute's wait was not started


# ------------------------------------------------------------------ DynamoDB fails while the code is stored

class BrokenTable:
    """A Users table that refuses everything, with a message that must never reach a visitor."""

    def __getattr__(self, name):
        def refuse(*args, **kwargs):
            raise ClientError({"Error": {"Code": "ProvisionedThroughputExceededException", "Message": "secret-table-detail"}}, name)
        return refuse


def test_a_dynamodb_failure_storing_the_code_tells_the_visitor_nothing(local_client, asha, mailbox, monkeypatch, caplog):
    monkeypatch.setattr(reset_service, "_table", lambda: BrokenTable())
    with caplog.at_level(logging.ERROR):
        r = ask(local_client)
    assert r.status_code == 503 and r.json()["detail"] == reset_api.NOT_SENT  # the same words as a refused email
    assert "secret-table-detail" not in r.text and "dynamodb" not in r.text.lower() and "aws" not in r.text.lower()
    assert "could not be made" in caplog.text and "ProvisionedThroughputExceeded" in caplog.text  # the cause is logged
    assert EMAIL not in caplog.text and mailbox.to(EMAIL) == []


def test_a_dynamodb_failure_looks_like_an_email_failure_to_the_visitor(local_client, asha, mailbox, monkeypatch):
    with monkeypatch.context() as refused:
        refuse_ses(refused)
        email_failure = ask(local_client)
    reset_api.reset_limits()
    with monkeypatch.context() as broken:
        broken.setattr(reset_service, "_table", lambda: BrokenTable())
        storage_failure = ask(local_client)
    assert (storage_failure.status_code, storage_failure.json(), storage_failure.headers["cache-control"]) == \
           (email_failure.status_code, email_failure.json(), email_failure.headers["cache-control"])


def test_a_dynamodb_failure_does_not_use_up_the_per_email_limits(local_client, asha, mailbox, monkeypatch):
    with monkeypatch.context() as broken:
        broken.setattr(reset_service, "_table", lambda: BrokenTable())
        assert ask(local_client).status_code == 503
    assert ask(local_client).status_code == 202


def test_a_failed_account_lookup_gives_the_same_safe_answer(local_client, asha, mailbox, monkeypatch, caplog):
    def lookup_fails(email):
        raise AWSError("AWS error during lookup: secret-lookup-detail")
    monkeypatch.setattr(reset_service, "find_active_user", lookup_fails)
    with caplog.at_level(logging.ERROR):
        r = ask(local_client)
    assert r.status_code == 503 and r.json()["detail"] == reset_api.NOT_SENT and "secret-lookup-detail" not in r.text
    assert "secret-lookup-detail" in caplog.text


def test_an_unknown_email_is_not_changed_by_a_failing_users_table(local_client, asha, monkeypatch):
    monkeypatch.setattr(reset_service, "_table", lambda: BrokenTable())
    assert ask(local_client, "nobody@example.com").status_code == 202  # nothing to store, nothing to fail


# ------------------------------------------------------------------ the code

def test_the_right_code_gives_a_reset_token_and_is_used_up(local_client, asha, mailbox):
    token = to_token(local_client, mailbox)
    item = stored(asha["id"])
    assert "code_hash" not in item and item["token_hash"] != token and token not in json.dumps(item, default=str)
    assert verify(local_client, mailbox.code_for(EMAIL)).status_code == 400  # the same code again: no


def test_a_wrong_code_is_refused_without_saying_why(local_client, asha, mailbox):
    ask(local_client)
    code = mailbox.code_for(EMAIL)
    wrong = "000000" if code != "000000" else "111111"
    r = verify(local_client, wrong)
    assert r.status_code == 400 and r.json()["detail"] == reset_api.INVALID_CODE
    unknown = verify(local_client, wrong, "nobody@example.com")
    assert (unknown.status_code, unknown.json()) == (r.status_code, r.json())  # an unknown email looks alike
    assert stored(asha["id"])["attempts"] == 1


def test_five_wrong_tries_lock_the_code_even_for_the_right_one(local_client, asha, mailbox):
    ask(local_client)
    code = mailbox.code_for(EMAIL)
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(reset_service.MAX_ATTEMPTS):
        assert verify(local_client, wrong).status_code == 400
    assert verify(local_client, code).status_code == 400
    assert stored(asha["id"])["attempts"] == reset_service.MAX_ATTEMPTS  # no more than five were ever allowed


def test_a_new_code_starts_the_tries_over(local_client, asha, mailbox, no_wait):
    ask(local_client)
    old = mailbox.code_for(EMAIL)
    wrong = "000000" if old != "000000" else "111111"
    for _ in range(reset_service.MAX_ATTEMPTS):
        verify(local_client, wrong)
    ask(local_client)
    assert stored(asha["id"])["attempts"] == 0
    assert verify(local_client, mailbox.code_for(EMAIL)).status_code == 200


def test_a_code_stops_working_after_five_minutes(local_client, asha, mailbox, monkeypatch):
    ask(local_client)
    code = mailbox.code_for(EMAIL)
    now = reset_service._now()
    monkeypatch.setattr(reset_service, "_now", lambda: now + reset_service.CODE_TTL_SECONDS)
    r = verify(local_client, code)
    assert r.status_code == 400 and r.json()["detail"] == reset_api.INVALID_CODE


def test_a_code_still_works_just_before_it_expires(local_client, asha, mailbox, monkeypatch):
    ask(local_client)
    code = mailbox.code_for(EMAIL)
    now = reset_service._now()
    monkeypatch.setattr(reset_service, "_now", lambda: now + reset_service.CODE_TTL_SECONDS - 5)
    assert verify(local_client, code).status_code == 200


def test_a_new_code_replaces_the_old_one(local_client, asha, mailbox, no_wait):
    ask(local_client)
    first = mailbox.code_for(EMAIL)
    ask(local_client)
    second = mailbox.code_for(EMAIL)
    assert len(mailbox.to(EMAIL)) == 2
    if first != second:  # (one time in a million they are the same)
        assert verify(local_client, first).status_code == 400
    assert verify(local_client, second).status_code == 200


def test_a_code_of_another_account_does_not_work(local_client, asha, make_user, mailbox):
    make_user("ben", "ben@example.com", OLD)
    ask(local_client)
    ask(local_client, "ben@example.com")
    bens = mailbox.code_for("ben@example.com")
    if bens != mailbox.code_for(EMAIL):
        assert verify(local_client, bens).status_code == 400  # Asha's email with Ben's code


def test_the_code_must_be_six_digits(local_client, asha):
    for bad in ["12345", "1234567", "abcdef", "", "12 34"]:
        assert verify(local_client, bad).status_code == 422
    ask(local_client)  # spaces from a paste are fine
    assert verify(local_client, " 123 456 ").status_code == 400


# ------------------------------------------------------------------ the new password

def test_the_password_changes_and_the_old_one_stops_working(local_client, asha, mailbox):
    token = to_token(local_client, mailbox)
    r = confirm(local_client, token)
    assert r.status_code == 200 and "changed" in r.json()["message"]
    assert sign_in(local_client, NEW).status_code == 200
    old = sign_in(local_client, OLD)
    assert old.status_code == 401
    assert user_service.get_user(asha["id"])["password_hash"].startswith("pbkdf2_sha256$")  # hashed like any password
    assert NEW not in json.dumps(user_service.get_user(asha["id"]), default=str)
    assert stored(asha["id"]) is None  # the reset is gone
    assert len(mailbox.to(EMAIL)) == 2 and "changed" in mailbox.to(EMAIL)[-1].subject  # the owner is told


def test_signing_in_by_email_also_uses_the_new_password(local_client, asha, mailbox):
    confirm(local_client, to_token(local_client, mailbox))
    assert sign_in(local_client, NEW, EMAIL).status_code == 200


def test_a_sign_in_from_before_the_reset_ends(local_client, asha, mailbox):
    assert local_client.get("/api/auth/me", headers=asha["headers"]).status_code == 200
    confirm(local_client, to_token(local_client, mailbox))
    assert local_client.get("/api/auth/me", headers=asha["headers"]).status_code == 401
    fresh = sign_in(local_client, NEW).json()["access_token"]
    assert local_client.get("/api/auth/me", headers={"Authorization": f"Bearer {fresh}"}).status_code == 200


def test_resetting_also_ends_a_lockout(local_client, asha, mailbox):
    for _ in range(5):
        assert sign_in(local_client, "wrong password here").status_code == 401
    assert sign_in(local_client, OLD).status_code == 429
    confirm(local_client, to_token(local_client, mailbox))
    assert sign_in(local_client, NEW).status_code == 200


def test_the_token_works_once(local_client, asha, mailbox):
    token = to_token(local_client, mailbox)
    assert confirm(local_client, token).status_code == 200
    again = confirm(local_client, token, "another passphrase 77")
    assert again.status_code == 400 and again.json()["detail"] == reset_api.INVALID_RESET
    assert sign_in(local_client, NEW).status_code == 200  # and the replay changed nothing


def test_a_token_stops_working_after_ten_minutes(local_client, asha, mailbox, monkeypatch):
    token = to_token(local_client, mailbox)
    now = reset_service._now()
    monkeypatch.setattr(reset_service, "_now", lambda: now + reset_service.TOKEN_TTL_SECONDS)
    assert confirm(local_client, token).status_code == 400
    assert sign_in(local_client, OLD).status_code == 200


def test_a_new_code_cancels_an_earlier_token(local_client, asha, mailbox, no_wait):
    token = to_token(local_client, mailbox)
    ask(local_client)
    assert confirm(local_client, token).status_code == 400


def test_nobody_can_reset_without_a_verified_code(local_client, asha, make_user, mailbox):
    ask(local_client)  # a code exists, but was never entered
    assert confirm(local_client, "x" * 43).status_code == 400
    assert confirm(local_client, "x" * 43, email="nobody@example.com").status_code == 400
    assert sign_in(local_client, OLD).status_code == 200


def test_a_token_of_another_account_cannot_reset_this_one(local_client, asha, make_user, mailbox, no_wait):
    make_user("ben", "ben@example.com", OLD)
    ask(local_client, "ben@example.com")
    bens = verify(local_client, mailbox.code_for("ben@example.com"), "ben@example.com").json()["reset_token"]
    assert confirm(local_client, bens, email=EMAIL).status_code == 400
    assert sign_in(local_client, OLD).status_code == 200
    assert confirm(local_client, bens, email="ben@example.com").status_code == 200  # it still works for Ben


def test_a_weak_password_is_refused_and_the_token_is_kept(local_client, asha, mailbox):
    token = to_token(local_client, mailbox)
    for weak, why in [("short", "at least 12"), ("aaaaaaaaaaaaaaaa", "repeated"), (EMAIL, "not your username or email"),
                      ("asha" * 4, "repeated")]:
        r = confirm(local_client, token, weak)
        assert r.status_code == 422, weak
    assert "at least 12" in confirm(local_client, token, "short").json()["detail"]
    assert confirm(local_client, token, "x" * 129).status_code == 422
    assert sign_in(local_client, OLD).status_code == 200  # nothing changed
    assert confirm(local_client, token, NEW).status_code == 200  # the same token still did the job


def test_a_weak_password_is_only_discussed_with_somebody_holding_a_valid_token(local_client, asha, mailbox):
    ask(local_client)  # a code exists, but nobody has proved they have it
    for email in (EMAIL, "nobody@example.com"):
        r = confirm(local_client, "x" * 43, "short", email=email)
        assert (r.status_code, r.json()["detail"]) == (400, reset_api.INVALID_RESET)  # no hint which has an account


def test_the_two_passwords_must_match(local_client, asha, mailbox):
    token = to_token(local_client, mailbox)
    r = confirm(local_client, token, NEW, again="something else entirely 1")
    assert r.status_code == 422 and "do not match" in json.dumps(r.json())
    assert confirm(local_client, token, NEW).status_code == 200


def test_a_malformed_token_is_refused(local_client, asha):
    for bad in ["", "short", "has spaces in it which is not allowed", "x" * 300]:
        assert confirm(local_client, bad).status_code == 422


def test_the_administrators_own_login_is_not_touched(local_client, asha, mailbox):
    assert ask(local_client, ADMIN_USER + "@example.com").status_code == 202  # not an account: nothing sent
    confirm(local_client, to_token(local_client, mailbox))
    assert local_client.post("/api/auth/login", json={"username": ADMIN_USER, "password": ADMIN_PASSWORD}).status_code == 200


def test_other_accounts_and_customers_are_left_alone(local_client, asha, make_user, mailbox):
    ben_id, _ = make_user("ben", "ben@example.com", OLD)
    before = user_service.get_user(ben_id)
    confirm(local_client, to_token(local_client, mailbox))
    assert user_service.get_user(ben_id) == before
    assert sign_in(local_client, OLD, "ben").status_code == 200


# ------------------------------------------------------------------ limits

def test_a_second_request_within_a_minute_is_refused_for_everybody_alike(local_client, asha, mailbox):
    assert ask(local_client).status_code == 202
    again = ask(local_client)
    assert again.status_code == 429 and again.headers["retry-after"] == "60"
    assert ask(local_client, "nobody@example.com").status_code == 202
    assert ask(local_client, "nobody@example.com").status_code == 429  # an unknown email waits too
    assert len(mailbox.to(EMAIL)) == 1


def test_five_requests_an_hour_for_one_email(local_client, asha, mailbox, no_wait, monkeypatch):
    monkeypatch.setattr(reset_api, "_request_ip", NoLimit())
    assert [ask(local_client).status_code for _ in range(6)] == [202] * 5 + [429]
    assert len(mailbox.to(EMAIL)) == 5


def test_ten_requests_per_ten_minutes_from_one_computer(local_client, asha, no_wait):
    codes = [ask(local_client, f"person{i}@example.com").status_code for i in range(11)]
    assert codes == [202] * 10 + [429]


def test_verify_tries_are_limited_per_email_known_or_not(local_client, asha, mailbox):
    for email in (EMAIL, "nobody@example.com"):
        results = [verify(local_client, "123456", email).status_code for _ in range(11)]
        assert results[:10] == [400] * 10 and results[10] == 429


def test_a_limited_request_gives_nothing_away(local_client, asha):
    for _ in range(10):
        verify(local_client, "123456", "z@example.com")
    limited = verify(local_client, "123456", "z@example.com")
    again = verify(local_client, "123456", EMAIL)
    assert limited.status_code == 429 and again.status_code == 400  # another address is judged on its own


def test_confirm_attempts_are_limited_per_computer(local_client, asha):
    results = [confirm(local_client, "x" * 43).status_code for _ in range(21)]
    assert results[:20] == [400] * 20 and results[20] == 429


def test_the_limits_survive_a_restart(local_client, asha, mailbox):
    assert ask(local_client).status_code == 202
    reset_api.reset_limits()  # what a restart forgets: the counts kept in memory
    assert ask(local_client).status_code == 429  # the Users table still remembers


def test_health_says_whether_email_is_set_up(local_client, admin_headers):
    settings = local_client.get("/health", headers=admin_headers).json()["config"]
    assert settings["email_configured"] is True and settings["ses_region"] == config.SES_REGION
    assert "no-reply" not in json.dumps(settings)  # the sender address is not shown
