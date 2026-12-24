"""Regression tests from the code review: two administrators cannot remove or deactivate each other
into having none, and the account list and last-administrator check only read what they need."""
from unittest import mock

import pytest

import config
import database
import user_service
from conftest import ADMIN_PASSWORD
from test_auth import login

PASSWORD = "correct horse battery"


@pytest.fixture()
def client(local_client, resources):
    return local_client


def make_admin(make_user, name):
    user_id, headers = make_user(name)
    user_service.assign_role(user_id, "admin")
    return user_id, headers


def drop_admin_role(user_id):
    """What a second administrator's request does while this one is half way through."""
    database.get_dynamodb().Table(config.USER_ROLES_TABLE).delete_item(Key={"user_id": user_id, "role_id": "admin"})


def stale_first_look(monkeypatch):
    """The first last-administrator check sees what it saw before the other request finished."""
    real = user_service._other_active_administrators
    calls = []

    def check(user_id, tenant_id):
        calls.append(1)
        return True if len(calls) == 1 else real(user_id, tenant_id)
    monkeypatch.setattr(user_service, "_other_active_administrators", check)
    return calls


def stored(user_id):
    return database.get_dynamodb().Table(config.USERS_TABLE).get_item(Key={"user_id": user_id}, ConsistentRead=True)["Item"]


# ------------------------------------------------------------------ removing the admin role

def test_two_administrators_removing_each_others_role_cannot_leave_none(client, admin_headers, make_user, monkeypatch):
    alice, _ = make_admin(make_user, "alice")
    bob, _ = make_admin(make_user, "bob")
    stale_first_look(monkeypatch)
    drop_admin_role(alice)  # the other request got there first
    r = client.delete(f"/api/users/{bob}/roles/admin", headers=admin_headers)
    assert r.status_code == 409 and "last active administrator" in r.json()["detail"]
    assert "admin" in user_service.roles_of(bob)  # given back


def test_the_role_given_back_is_the_same_assignment(client, admin_headers, make_user, monkeypatch):
    alice, _ = make_admin(make_user, "alice")
    bob, _ = make_admin(make_user, "bob")
    table = database.get_dynamodb().Table(config.USER_ROLES_TABLE)
    before = table.get_item(Key={"user_id": bob, "role_id": "admin"}, ConsistentRead=True)["Item"]
    stale_first_look(monkeypatch)
    drop_admin_role(alice)
    with pytest.raises(user_service.LastAdministratorError):
        user_service.remove_role(bob, "admin")
    assert table.get_item(Key={"user_id": bob, "role_id": "admin"}, ConsistentRead=True)["Item"] == before


def test_removing_the_admin_role_while_another_administrator_stands_still_works(client, admin_headers, make_user):
    alice, _ = make_admin(make_user, "alice")
    bob, _ = make_admin(make_user, "bob")
    assert client.delete(f"/api/users/{bob}/roles/admin", headers=admin_headers).status_code == 204
    assert user_service.roles_of(bob) == ["user"] and "admin" in user_service.roles_of(alice)


def test_a_disabled_other_administrator_does_not_count_as_standing(client, admin_headers, make_user):
    alice, _ = make_admin(make_user, "alice")
    bob, _ = make_admin(make_user, "bob")
    user_service.set_status(alice, "disabled")  # allowed: bob is still active
    # bob is now the only active one; the role of the only administrator can still be taken by the
    # environment's administrator, as before (nobody else held it when the request started)
    assert client.delete(f"/api/users/{bob}/roles/admin", headers=admin_headers).status_code == 204


def test_other_roles_and_the_bootstrap_administrators_repair_path_are_unchanged(client, admin_headers, make_user):
    bob, _ = make_admin(make_user, "bob")  # the only administrator account
    assert client.delete(f"/api/users/{bob}/roles/user", headers=admin_headers).status_code == 204
    assert client.delete(f"/api/users/{bob}/roles/admin", headers=admin_headers).status_code == 204
    assert client.delete(f"/api/users/{bob}/roles/admin", headers=admin_headers).status_code == 404


def test_removing_a_role_an_account_lacks_is_still_404_without_a_rollback(client, admin_headers, make_user):
    alice, _ = make_admin(make_user, "alice")
    bob, _ = make_user("bob")
    assert client.delete(f"/api/users/{bob}/roles/admin", headers=admin_headers).status_code == 404
    assert user_service.roles_of(alice) == ["admin", "user"]


# ------------------------------------------------------------------ deactivating

def test_two_administrators_deactivating_each_other_cannot_leave_none(client, admin_headers, make_user, monkeypatch):
    alice, _ = make_admin(make_user, "alice")
    bob, bob_headers = make_admin(make_user, "bob")
    before = stored(bob)
    stale_first_look(monkeypatch)
    drop_admin_role(alice)
    r = client.put(f"/api/users/{bob}/status", json={"status": "disabled"}, headers=admin_headers)
    assert r.status_code == 409 and "last active administrator" in r.json()["detail"]
    after = stored(bob)
    assert after["status"] == "active" and "tokens_valid_after" not in after
    assert after["updated_at"] == before["updated_at"]
    assert client.get("/api/users", headers=bob_headers).status_code == 200  # bob's session was not killed
    assert login(client, username="bob", password=PASSWORD).status_code == 200


def test_the_old_cut_off_for_sessions_is_restored_when_a_deactivation_is_undone(client, admin_headers, make_user, monkeypatch):
    alice, _ = make_admin(make_user, "alice")
    bob, _ = make_admin(make_user, "bob")
    user_service.set_status(bob, "disabled")
    user_service.set_status(bob, "active")
    cutoff = stored(bob)["tokens_valid_after"]
    stale_first_look(monkeypatch)
    drop_admin_role(alice)
    with pytest.raises(user_service.LastAdministratorError):
        user_service.set_status(bob, "disabled")
    assert stored(bob)["tokens_valid_after"] == cutoff and stored(bob)["status"] == "active"


def test_deactivating_while_another_administrator_stands_still_works(client, admin_headers, make_user):
    alice, _ = make_admin(make_user, "alice")
    bob, _ = make_admin(make_user, "bob")
    assert client.put(f"/api/users/{bob}/status", json={"status": "disabled"}, headers=admin_headers).status_code == 200
    assert stored(bob)["status"] == "disabled" and "tokens_valid_after" in stored(bob)


def test_the_last_administrator_is_still_refused_up_front(client, admin_headers, make_user):
    alice, _ = make_admin(make_user, "alice")
    r = client.put(f"/api/users/{alice}/status", json={"status": "disabled"}, headers=admin_headers)
    assert r.status_code == 409 and stored(alice)["status"] == "active"


# ------------------------------------------------------------------ reading only what is needed

def test_the_filtered_scan_returns_only_the_wanted_items_and_attributes(client, make_user):
    make_user("asha")
    login(client, username="asha", password="wrong")  # leaves a lockout item in the Users table
    found = user_service._scan_where(config.USERS_TABLE, "#t = :u", {"#t": "item_type"}, {":u": "user"},
                                     keep=("user_id", "username"))
    assert [set(i) for i in found] == [{"user_id", "username"}]  # no claims, no lockout, no hash


def test_the_filtered_scan_follows_pages(client, make_user, monkeypatch):
    make_user("asha")
    make_user("ravi")
    real = database.get_dynamodb().client.scan
    calls = []

    def one_item_pages(**kwargs):
        calls.append(kwargs.get("ExclusiveStartKey"))
        response = real(Limit=1, **kwargs)
        return response
    with mock.patch.object(database.get_dynamodb().client, "scan", side_effect=one_item_pages):
        found = user_service._scan_where(config.USERS_TABLE, "#t = :u", {"#t": "item_type"}, {":u": "user"},
                                         keep=("username",))
    assert sorted(i["username"] for i in found) == ["asha", "ravi"] and len(calls) > 1


def test_the_account_list_never_carries_hashes_and_ignores_sign_in_bookkeeping(client, admin_headers, make_user):
    make_user("asha")
    login(client, username="asha", password="wrong")  # a lockout item
    client.post("/api/auth/logout", headers=admin_headers)  # a revoked#... item
    fresh = client.post("/api/auth/login", json={"username": "test-admin", "password": ADMIN_PASSWORD}).json()["access_token"]
    listed = user_service.list_users(config.DEFAULT_TENANT_ID)
    assert [u["username"] for u in listed] == ["asha"]
    assert not {"password_hash", "tokens_valid_after"} & set(listed[0]) and listed[0]["roles"] == ["user"]
    r = client.get("/api/users", headers={"Authorization": f"Bearer {fresh}"})
    assert r.status_code == 200 and r.json()[0]["email"] == "asha@example.com" and "password" not in r.text.lower()


def test_the_account_list_is_limited_to_the_tenant(client, make_user):
    make_user("asha")
    assert user_service.list_users("another-tenant") == []


def test_the_last_administrator_check_reads_only_admin_assignments(client, make_user, monkeypatch):
    alice, _ = make_admin(make_user, "alice")
    bob, _ = make_admin(make_user, "bob")
    make_user("carol")
    scans = []
    real = database.get_dynamodb().client.scan

    def spy(**kwargs):
        scans.append(kwargs)
        return real(**kwargs)
    with mock.patch.object(database.get_dynamodb().client, "scan", side_effect=spy):
        assert user_service._other_active_administrators(alice, config.DEFAULT_TENANT_ID) is True
    assert len(scans) == 1 and scans[0]["TableName"] == config.USER_ROLES_TABLE
    assert "FilterExpression" in scans[0] and scans[0]["ExpressionAttributeValues"] == {":admin": {"S": "admin"}}


def test_live_access_is_the_same_as_before(client, make_user):
    user_id, _ = make_user("asha")
    status, roles, cutoff = user_service.live_access(user_id)
    assert (status, roles, cutoff) == ("active", ["user"], 0)
    assert user_service.live_access("nobody") is None
    user, held = user_service.live_account(user_id)
    assert user["email"] == "asha@example.com" and held == ["user"]
