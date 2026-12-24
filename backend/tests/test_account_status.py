"""Activating and deactivating accounts: sign-in, live sessions, and the last administrator."""
import time

import pytest

import config
import user_service
from test_auth import bearer, forge, login

PASSWORD = "correct horse battery"


@pytest.fixture()
def client(local_client, resources):
    return local_client


def status_of(client, headers, user_id):
    return next(u["status"] for u in client.get("/api/users", headers=headers).json() if u["user_id"] == user_id)


def put(client, headers, user_id, status):
    return client.put(f"/api/users/{user_id}/status", headers=headers, json={"status": status})


def make_admin(make_user, name):
    user_id, headers = make_user(name)
    user_service.assign_role(user_id, "admin")
    return user_id, headers


# ------------------------------------------------------------------ deactivate and activate

def test_the_administrator_deactivates_and_activates_an_account(client, admin_headers, make_user):
    user_id, _ = make_user("asha")
    r = put(client, admin_headers, user_id, "disabled")
    assert r.status_code == 200 and r.json()["status"] == "disabled" and r.json()["roles"] == ["user"]
    assert r.headers["cache-control"] == "no-store" and "password" not in r.text.lower()
    assert status_of(client, admin_headers, user_id) == "disabled"
    r = put(client, admin_headers, user_id, "active")
    assert r.status_code == 200 and r.json()["status"] == "active"
    assert status_of(client, admin_headers, user_id) == "active"


def test_a_deactivated_account_cannot_sign_in_by_username_or_email(client, admin_headers, make_user):
    user_id, _ = make_user("asha")
    put(client, admin_headers, user_id, "disabled")
    for name in ("asha", "asha@example.com"):
        r = login(client, username=name, password=PASSWORD)
        assert r.status_code == 403 and "disabled" in r.json()["detail"], name
    assert login(client, username="asha", password="wrong password").status_code == 401  # no hint for wrong passwords
    put(client, admin_headers, user_id, "active")
    assert login(client, username="asha", password=PASSWORD).status_code == 200


def test_sessions_that_were_open_stop_working_at_once(client, admin_headers, make_user):
    user_id, headers = make_user("asha")
    assert client.get("/api/auth/me", headers=headers).status_code == 200
    put(client, admin_headers, user_id, "disabled")
    for path in ("/api/auth/me", "/api/menus", "/api/users"):
        assert client.get(path, headers=headers).status_code == 401, path
    assert client.post("/api/auth/logout", headers=headers).status_code == 401


def test_old_sessions_stay_dead_after_the_account_is_activated_again(client, admin_headers, make_user):
    user_id, old = make_user("asha")
    put(client, admin_headers, user_id, "disabled")
    put(client, admin_headers, user_id, "active")
    r = client.get("/api/auth/me", headers=old)
    assert r.status_code == 401 and "deactivated" in r.json()["detail"]
    fresh = login(client, username="asha", password=PASSWORD)
    assert fresh.status_code == 200
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {fresh.json()['access_token']}"}).status_code == 200


def test_a_deactivated_administrator_loses_the_admin_apis_with_the_old_token(client, admin_headers, make_user):
    first, first_headers = make_admin(make_user, "boss")
    second, _ = make_admin(make_user, "deputy")
    assert client.get("/api/users", headers=first_headers).status_code == 200
    assert put(client, admin_headers, first, "disabled").status_code == 200
    assert client.get("/api/users", headers=first_headers).status_code == 401
    assert client.post("/api/menus", headers=first_headers, json={"menu_name": "x", "menu_url": "/x"}).status_code == 401


def test_deactivating_changes_nothing_else_about_the_account(client, admin_headers, make_user):
    user_id, _ = make_user("asha")
    other, other_headers = make_user("ravi")
    before = user_service.get_user(user_id)
    put(client, admin_headers, user_id, "disabled")
    after = user_service.get_user(user_id)
    assert {k: v for k, v in after.items() if k not in ("status", "updated_at", "tokens_valid_after")} == \
           {k: v for k, v in before.items() if k not in ("status", "updated_at")}
    assert after["password_hash"] == before["password_hash"] and after["updated_at"] >= before["updated_at"]
    assert after["tokens_valid_after"] <= time.time() * 1000 + 1
    assert user_service.roles_of(user_id) == ["user"]
    assert client.get("/api/auth/me", headers=other_headers).status_code == 200  # others are not affected
    assert status_of(client, admin_headers, other) == "active"


def test_setting_the_same_status_again_is_harmless(client, admin_headers, make_user):
    user_id, _ = make_user("asha")
    assert put(client, admin_headers, user_id, "active").status_code == 200
    put(client, admin_headers, user_id, "disabled")
    stamp = user_service.get_user(user_id)["tokens_valid_after"]
    assert put(client, admin_headers, user_id, "disabled").status_code == 200
    assert user_service.get_user(user_id)["tokens_valid_after"] == stamp


# ------------------------------------------------------------------ who may do it

def test_only_an_administrator_may_change_a_status(client, admin_headers, make_user):
    user_id, user_headers = make_user("asha")
    _, other_headers = make_user("ravi")
    assert put(client, user_headers, user_id, "disabled").status_code == 403
    assert put(client, other_headers, user_id, "disabled").status_code == 403
    assert client.put(f"/api/users/{user_id}/status", json={"status": "disabled"}).status_code == 401
    assert put(client, {"Authorization": "Bearer nonsense"}, user_id, "disabled").status_code == 401
    assert put(client, bearer(forge(role="viewer")), user_id, "disabled").status_code == 403
    assert status_of(client, admin_headers, user_id) == "active"


def test_an_administrator_cannot_deactivate_their_own_account(client, admin_headers, make_user):
    me, my_headers = make_admin(make_user, "boss")
    other, _ = make_admin(make_user, "deputy")
    r = put(client, my_headers, me, "disabled")
    assert r.status_code == 409 and "your own" in r.json()["detail"]
    assert status_of(client, my_headers, me) == "active"
    assert put(client, my_headers, me, "active").status_code == 200  # "activate" for oneself is harmless
    assert put(client, my_headers, other, "disabled").status_code == 200  # another account is fine


def test_unknown_accounts_and_bad_bodies_are_refused(client, admin_headers, make_user):
    user_id, _ = make_user("asha")
    assert put(client, admin_headers, "nobody", "disabled").status_code == 404
    for body in ({"status": "inactive"}, {"status": ""}, {}, {"status": "disabled", "roles": ["admin"]}, {"status": None}):
        assert client.put(f"/api/users/{user_id}/status", headers=admin_headers, json=body).status_code == 422, body
    assert status_of(client, admin_headers, user_id) == "active"


def test_an_administrator_never_reaches_another_tenants_account(client, admin_headers, make_user):
    stranger = user_service.create_user("zed", "zed@example.com", PASSWORD, "another-tenant")["user_id"]
    assert put(client, admin_headers, stranger, "disabled").status_code == 404
    assert user_service.get_user(stranger)["status"] == "active"


# ------------------------------------------------------------------ the last active administrator

def test_the_last_active_administrator_cannot_be_deactivated(client, admin_headers, make_user):
    only, only_headers = make_admin(make_user, "boss")
    r = put(client, admin_headers, only, "disabled")  # even by the administrator of the environment
    assert r.status_code == 409 and "last active administrator" in r.json()["detail"]
    assert status_of(client, admin_headers, only) == "active"
    assert client.get("/api/users", headers=only_headers).status_code == 200


def test_with_two_administrators_one_may_go_but_not_the_last(client, admin_headers, make_user):
    first, _ = make_admin(make_user, "boss")
    second, _ = make_admin(make_user, "deputy")
    assert put(client, admin_headers, first, "disabled").status_code == 200
    assert put(client, admin_headers, second, "disabled").status_code == 409
    assert put(client, admin_headers, first, "active").status_code == 200
    assert put(client, admin_headers, second, "disabled").status_code == 200  # first is active again
    assert put(client, admin_headers, first, "disabled").status_code == 409


def test_a_deactivated_administrator_does_not_count_as_active(client, admin_headers, make_user):
    first, _ = make_admin(make_user, "boss")
    second, _ = make_admin(make_user, "deputy")
    put(client, admin_headers, first, "disabled")
    assert put(client, admin_headers, second, "disabled").status_code == 409


def test_regular_users_can_always_be_deactivated(client, admin_headers, make_user):
    make_admin(make_user, "boss")
    user_id, _ = make_user("asha")
    assert put(client, admin_headers, user_id, "disabled").status_code == 200


# ------------------------------------------------------------------ the old console way still works

def test_an_account_disabled_by_hand_in_the_table_is_shown_and_blocked(client, admin_headers, make_user):
    user_id, headers = make_user("asha")
    from database import get_dynamodb
    get_dynamodb().Table(config.USERS_TABLE).update_item(
        Key={"user_id": user_id}, UpdateExpression="SET #s = :s", ExpressionAttributeNames={"#s": "status"},
        ExpressionAttributeValues={":s": "disabled"})
    assert status_of(client, admin_headers, user_id) == "disabled"
    assert client.get("/api/auth/me", headers=headers).status_code == 401
    assert put(client, admin_headers, user_id, "active").status_code == 200
    assert login(client, username="asha", password=PASSWORD).status_code == 200
