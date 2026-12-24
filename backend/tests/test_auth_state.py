"""Sign-outs and failed logins survive a restart of the server (they are kept in the Users table)."""
import time

import pytest

import auth
import auth_state
import config
import create_resources
import database
import user_service
from conftest import ADMIN_PASSWORD, ADMIN_USER
from test_auth import bearer, login


def restart():
    """What a restart does to this server: everything held in memory is gone."""
    auth.reset_failures()


def stored_items():
    return database.get_dynamodb().Table(config.USERS_TABLE).scan_all()


def failed_logins(client, count, username=ADMIN_USER):
    for _ in range(count):
        assert login(client, username=username, password="wrong").status_code == 401


# ------------------------------------------------------------------ signed-out tokens

def test_a_signed_out_token_stays_refused_after_a_restart(local_client, resources, admin_headers):
    assert local_client.post("/api/auth/logout", headers=admin_headers).status_code == 204
    restart()
    for path in ("/api/auth/me", "/api/menus", "/customers"):
        r = local_client.get(path, headers=admin_headers)
        assert r.status_code == 401 and "signed out" in r.json()["detail"], path


def test_other_sessions_and_new_logins_are_not_affected_by_a_stored_sign_out(local_client, resources, admin_headers):
    other = {"Authorization": f"Bearer {login(local_client).json()['access_token']}"}
    local_client.post("/api/auth/logout", headers=admin_headers)
    restart()
    assert local_client.get("/api/auth/me", headers=other).status_code == 200
    assert local_client.get("/api/auth/me", headers=bearer(login(local_client).json()["access_token"])).status_code == 200


def test_a_signed_out_account_of_the_database_stays_out_after_a_restart(local_client, make_user):
    _, headers = make_user()
    assert local_client.post("/api/auth/logout", headers=headers).status_code == 204
    restart()
    assert local_client.get("/api/auth/me", headers=headers).status_code == 401


def test_the_stored_sign_out_holds_a_label_not_the_token(local_client, resources, admin_headers):
    token = admin_headers["Authorization"].split()[1]
    local_client.post("/api/auth/logout", headers=admin_headers)
    items = [i for i in stored_items() if i["user_id"].startswith("revoked#")]
    assert len(items) == 1
    item = items[0]
    assert item["item_type"] == "revoked_token" and item["user_id"].count(".") == 0
    assert token not in str(item) and item["ttl"] > time.time()
    # lives until the token would have expired anyway, plus a minute, then DynamoDB removes it
    assert item["ttl"] <= time.time() + config.AUTH_TOKEN_TTL_MINUTES * 60 + 120


def test_a_failed_check_of_the_stored_sign_outs_refuses_rather_than_trusts(local_client, resources, admin_headers, monkeypatch):
    def broken(_token_id):
        raise database.AWSError("down")
    monkeypatch.setattr(auth_state, "is_token_revoked", broken)
    r = local_client.get("/api/auth/me", headers=admin_headers)
    assert r.status_code == 503 and "try again" in r.json()["detail"].lower()


def test_a_sign_out_that_cannot_be_stored_still_signs_out_this_server(local_client, resources, admin_headers, monkeypatch):
    def broken(*_args):
        raise database.AWSError("down")
    monkeypatch.setattr(auth_state, "revoke_token", broken)
    assert local_client.post("/api/auth/logout", headers=admin_headers).status_code == 204
    assert local_client.get("/api/auth/me", headers=admin_headers).status_code == 401


def test_signing_out_and_in_work_without_the_users_table(local_client, admin_headers):
    """No table (accounts never set up): the old in-memory behaviour, no errors."""
    assert local_client.post("/api/auth/logout", headers=admin_headers).status_code == 204
    assert local_client.get("/api/auth/me", headers=admin_headers).status_code == 401
    assert login(local_client).status_code == 200


# ------------------------------------------------------------------ lockout

def test_a_lockout_survives_a_restart(local_client, resources):
    failed_logins(local_client, auth.MAX_FAILURES)
    restart()
    r = login(local_client)  # the right password, but still locked
    assert r.status_code == 429 and 0 < int(r.headers["Retry-After"]) <= auth.LOCKOUT_SECONDS + 1


def test_failures_below_the_limit_also_add_up_across_a_restart(local_client, resources):
    failed_logins(local_client, auth.MAX_FAILURES - 2)
    restart()
    failed_logins(local_client, 1)
    restart()
    failed_logins(local_client, 1)
    assert login(local_client).status_code == 429


def test_a_lockout_of_an_account_from_the_database_survives_a_restart(local_client, make_user):
    make_user("asha")
    failed_logins(local_client, auth.MAX_FAILURES, username="asha")
    restart()
    assert login(local_client, username="asha", password="correct horse battery").status_code == 429
    assert login(local_client, username="someone-else", password="x").status_code == 401  # others unaffected


def test_the_stored_lockout_ends_with_the_window(local_client, resources, monkeypatch):
    failed_logins(local_client, auth.MAX_FAILURES)
    restart()
    assert login(local_client).status_code == 429
    later = time.time() + auth.LOCKOUT_SECONDS + 5
    monkeypatch.setattr(auth_state.time, "time", lambda: later)
    monkeypatch.setattr(auth.time, "time", lambda: later)
    assert login(local_client).status_code == 200


def test_a_good_login_clears_the_stored_failures_too(local_client, resources):
    failed_logins(local_client, auth.MAX_FAILURES - 1)
    assert login(local_client).status_code == 200
    assert not [i for i in stored_items() if i["user_id"].startswith("lockout#")]
    restart()
    failed_logins(local_client, auth.MAX_FAILURES - 1)  # a fresh count, not the old four plus these
    assert login(local_client).status_code == 200


def test_the_stored_failures_do_not_name_who_was_tried(local_client, resources):
    failed_logins(local_client, 2, username="Secret.Person@Example.com")
    items = [i for i in stored_items() if i["user_id"].startswith("lockout#")]
    assert len(items) == 1
    assert "secret" not in str(items[0]).lower() and items[0]["item_type"] == "lockout"
    assert len(items[0]["failures"]) == 2 and items[0]["ttl"] > time.time()


def test_names_are_counted_the_same_whatever_the_capitals(local_client, resources):
    failed_logins(local_client, 3, username="Ghost")
    failed_logins(local_client, 2, username="gHOST")
    restart()
    assert login(local_client, username="ghost", password="x").status_code == 429


def test_without_the_users_table_the_in_memory_lockout_still_works(local_client):
    failed_logins(local_client, auth.MAX_FAILURES)
    assert login(local_client).status_code == 429


def test_when_the_stored_failures_cannot_be_read_the_memory_count_still_locks(local_client, resources, monkeypatch):
    def broken(*_args):
        raise database.AWSError("down")
    monkeypatch.setattr(auth_state, "recent_failures", broken)
    monkeypatch.setattr(auth_state, "record_failure", broken)
    failed_logins(local_client, auth.MAX_FAILURES)
    assert login(local_client).status_code == 429


def test_a_login_still_works_when_the_stored_failures_cannot_be_cleared(local_client, resources, monkeypatch):
    failed_logins(local_client, 2)

    def broken(*_args):
        raise database.AWSError("down")
    monkeypatch.setattr(auth_state, "clear_failures", broken)
    assert login(local_client).status_code == 200


# ------------------------------------------------------------------ living next to the accounts

def test_stored_sign_in_state_is_never_listed_or_used_as_an_account(local_client, make_user, admin_headers):
    _, headers = make_user("asha")
    failed_logins(local_client, 2, username="asha")
    local_client.post("/api/auth/logout", headers=headers)
    assert any(i["user_id"].startswith("lockout#") for i in stored_items())
    assert [u["username"] for u in local_client.get("/api/users", headers=admin_headers).json()] == ["asha"]
    assert user_service.get_user(next(i["user_id"] for i in stored_items() if i["user_id"].startswith("revoked#"))) is None
    assert user_service.find_by_identifier("revoked#whatever") is None


# ------------------------------------------------------------------ clean-up setting

def test_creating_the_account_tables_turns_on_time_to_live():
    create_resources.create_auth_tables()
    ttl = create_resources.get_client("dynamodb").describe_time_to_live(TableName=config.USERS_TABLE)["TimeToLiveDescription"]
    assert ttl["TimeToLiveStatus"] in ("ENABLED", "ENABLING") and ttl["AttributeName"] == auth_state.TTL_ATTRIBUTE


def test_turning_on_time_to_live_twice_changes_nothing_and_does_not_fail(capsys):
    create_resources.create_auth_tables()
    create_resources.create_auth_tables()
    assert "already on" in capsys.readouterr().out


def test_time_to_live_is_not_forced_on_the_other_tables():
    create_resources.create_table()
    create_resources.create_menus_table()
    create_resources.create_auth_tables()
    for table in (config.DYNAMODB_TABLE, config.MENUS_TABLE, config.ROLES_TABLE, config.USER_ROLES_TABLE):
        status = create_resources.get_client("dynamodb").describe_time_to_live(TableName=table)["TimeToLiveDescription"]
        assert status["TimeToLiveStatus"] == "DISABLED", table


def test_a_refused_time_to_live_setting_is_reported_and_does_not_stop_setup(monkeypatch, capsys):
    from botocore.exceptions import ClientError
    real = create_resources.get_client

    class Refusing:
        def __init__(self, client):
            self._client = client

        def update_time_to_live(self, **_kw):
            raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "UpdateTimeToLive")

        def __getattr__(self, name):
            return getattr(self._client, name)

    monkeypatch.setattr(create_resources, "get_client", lambda service: Refusing(real(service)))
    create_resources.create_auth_tables()
    out = capsys.readouterr().out
    assert "Could not turn on time-to-live" in out and "AccessDeniedException" in out
    assert config.USERS_TABLE in out
