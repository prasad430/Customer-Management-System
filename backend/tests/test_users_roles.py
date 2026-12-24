"""Users and roles: the administrator's APIs, role-based authorization and tenant isolation."""
import pytest

import config
import user_service
from test_auth import bearer, forge

TENANT = config.DEFAULT_TENANT_ID


@pytest.fixture()
def client(local_client, resources):
    return local_client


def role_ids(client, headers, user_id):
    users = client.get("/api/users", headers=headers).json()
    return next(u["roles"] for u in users if u["user_id"] == user_id)


# ------------------------------------------------------------------ listing

def test_the_administrator_lists_accounts_with_their_roles(client, admin_headers, make_user):
    make_user("asha")
    make_user("ravi")
    r = client.get("/api/users", headers=admin_headers)
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    users = r.json()
    assert [u["username"] for u in users] == ["asha", "ravi"]  # oldest first
    assert users[0].keys() == {"user_id", "username", "email", "status", "roles", "created_at", "updated_at"}
    assert users[0]["roles"] == ["user"] and users[0]["status"] == "active" and users[0]["email"] == "asha@example.com"
    assert "password" not in r.text.lower() and "pbkdf2" not in r.text and "claim#" not in r.text


def test_the_list_is_empty_before_anyone_registers(client, admin_headers):
    assert client.get("/api/users", headers=admin_headers).json() == []


def test_the_administrator_lists_the_roles(client, admin_headers):
    r = client.get("/api/roles", headers=admin_headers)
    assert r.status_code == 200
    roles = r.json()
    assert [x["role_id"] for x in roles] == ["admin", "user"]
    assert roles[0].keys() == {"role_id", "role_name", "description", "created_at"}
    assert roles[0]["description"] and roles[0]["created_at"]


def test_user_and_role_routes_refuse_everybody_who_is_not_an_administrator(client, make_user):
    uid, regular = make_user()
    for headers, expected in [({}, 401), (regular, 403), (bearer("garbage"), 401), (bearer(forge(role="viewer")), 403)]:
        calls = [client.get("/api/users", headers=headers), client.get("/api/roles", headers=headers),
                 client.post(f"/api/users/{uid}/roles", json={"role_id": "admin"}, headers=headers),
                 client.delete(f"/api/users/{uid}/roles/user", headers=headers)]
        assert [c.status_code for c in calls] == [expected] * 4
    assert role_ids(client, bearer(forge()), uid) == ["user"]  # nothing changed


# ------------------------------------------------------------------ giving and taking roles

def test_the_administrator_gives_a_role_and_it_is_stored(client, admin_headers, make_user):
    uid, _ = make_user()
    r = client.post(f"/api/users/{uid}/roles", json={"role_id": "admin"}, headers=admin_headers)
    assert r.status_code == 201
    assert r.json()["roles"] == ["admin", "user"] and r.json()["user_id"] == uid
    from database import get_dynamodb
    raw = get_dynamodb().Table(config.USER_ROLES_TABLE).get_item(Key={"user_id": uid, "role_id": "admin"})["Item"]
    assert set(raw) == {"user_role_id", "user_id", "role_id", "assigned_at"}


def test_a_role_is_given_only_once(client, admin_headers, make_user):
    uid, _ = make_user()
    assert client.post(f"/api/users/{uid}/roles", json={"role_id": "admin"}, headers=admin_headers).status_code == 201
    r = client.post(f"/api/users/{uid}/roles", json={"role_id": "admin"}, headers=admin_headers)
    assert r.status_code == 409 and "already has" in r.json()["detail"]
    assert role_ids(client, admin_headers, uid).count("admin") == 1


def test_unknown_users_and_roles_are_404(client, admin_headers, make_user):
    uid, _ = make_user()
    assert client.post("/api/users/nobody/roles", json={"role_id": "admin"}, headers=admin_headers).status_code == 404
    assert client.post(f"/api/users/{uid}/roles", json={"role_id": "superuser"}, headers=admin_headers).status_code == 404
    assert client.delete(f"/api/users/{uid}/roles/admin", headers=admin_headers).status_code == 404  # never had it
    assert client.delete("/api/users/nobody/roles/user", headers=admin_headers).status_code == 404


@pytest.mark.parametrize("body", [{}, {"role_id": ""}, {"role_id": "a b"}, {"role_id": "x" * 65},
                                  {"role_id": "admin", "extra": 1}, {"role_id": 5}])
def test_a_bad_role_request_is_422(client, admin_headers, make_user, body):
    uid, _ = make_user()
    assert client.post(f"/api/users/{uid}/roles", json=body, headers=admin_headers).status_code == 422


def test_the_administrator_takes_a_role_away(client, admin_headers, make_user):
    uid, _ = make_user()
    client.post(f"/api/users/{uid}/roles", json={"role_id": "admin"}, headers=admin_headers)
    assert client.delete(f"/api/users/{uid}/roles/admin", headers=admin_headers).status_code == 204
    assert role_ids(client, admin_headers, uid) == ["user"]
    assert client.delete(f"/api/users/{uid}/roles/admin", headers=admin_headers).status_code == 404  # already gone


# ------------------------------------------------------------------ the roles decide what an account may do

def test_giving_the_admin_role_takes_effect_at_once_and_so_does_taking_it_away(client, admin_headers, make_user):
    uid, mine = make_user()
    assert client.get("/customers", headers=mine).status_code == 403
    client.post(f"/api/users/{uid}/roles", json={"role_id": "admin"}, headers=admin_headers)
    # the very same token, issued before the role existed, now opens the administrator's routes
    assert client.get("/customers", headers=mine).status_code == 200
    assert client.get("/api/users", headers=mine).status_code == 200
    assert client.get("/api/auth/me", headers=mine).json()["role"] == "admin"
    client.delete(f"/api/users/{uid}/roles/admin", headers=admin_headers)
    assert client.get("/customers", headers=mine).status_code == 403
    assert client.get("/api/auth/me", headers=mine).json()["role"] == "user"


def test_an_account_that_signs_in_after_being_made_admin_gets_the_admin_role(client, admin_headers, make_user):
    uid, _ = make_user("boss")
    client.post(f"/api/users/{uid}/roles", json={"role_id": "admin"}, headers=admin_headers)
    r = client.post("/api/auth/login", json={"username": "boss@example.com", "password": "correct horse battery"})
    assert r.json()["role"] == "admin" and r.json()["roles"] == ["admin", "user"]


def test_a_database_administrator_can_manage_menus_users_and_customers(client, admin_headers, make_user):
    uid, boss = make_user("boss")
    client.post(f"/api/users/{uid}/roles", json={"role_id": "admin"}, headers=admin_headers)
    made = client.post("/api/menus", json={"menu_name": "Mine", "menu_url": "/mine"}, headers=boss)
    assert made.status_code == 201 and made.json()["tenant_id"] == TENANT
    assert client.put(f"/api/menus/{made.json()['menu_id']}", json={"menu_name": "Changed"}, headers=boss).status_code == 200
    assert client.delete(f"/api/menus/{made.json()['menu_id']}", headers=boss).status_code == 204
    assert client.get("/customers", headers=boss).status_code == 200
    other, _ = make_user("other")
    assert client.post(f"/api/users/{other}/roles", json={"role_id": "admin"}, headers=boss).status_code == 201
    assert client.get("/health", headers=boss).json()["config"]["menus_table"] == "TestMenus"


def test_a_regular_user_still_cannot_create_update_or_delete_menus(client, admin_headers, make_user):
    _, regular = make_user()
    made = client.post("/api/menus", json={"menu_name": "Real", "menu_url": "/real"}, headers=admin_headers).json()
    assert client.post("/api/menus", json={"menu_name": "X", "menu_url": "/x"}, headers=regular).status_code == 403
    assert client.put(f"/api/menus/{made['menu_id']}", json={"menu_name": "Hacked"}, headers=regular).status_code == 403
    assert client.delete(f"/api/menus/{made['menu_id']}", headers=regular).status_code == 403
    assert client.get(f"/api/menus/{made['menu_id']}").json()["menu_name"] == "Real"


def test_an_administrator_cannot_remove_their_own_admin_role(client, admin_headers, make_user):
    uid, boss = make_user("boss")
    client.post(f"/api/users/{uid}/roles", json={"role_id": "admin"}, headers=admin_headers)
    r = client.delete(f"/api/users/{uid}/roles/admin", headers=boss)
    assert r.status_code == 409 and "own administrator role" in r.json()["detail"]
    assert "admin" in role_ids(client, boss, uid)
    assert client.delete(f"/api/users/{uid}/roles/admin", headers=admin_headers).status_code == 204  # another admin may


def test_a_disabled_account_stops_working_at_once(client, admin_headers, make_user):
    uid, mine = make_user("boss")
    client.post(f"/api/users/{uid}/roles", json={"role_id": "admin"}, headers=admin_headers)
    assert client.get("/customers", headers=mine).status_code == 200
    from database import get_dynamodb
    users = get_dynamodb().Table(config.USERS_TABLE)
    users.put_item(Item={**users.get_item(Key={"user_id": uid})["Item"], "status": "disabled"})
    r = client.get("/customers", headers=mine)
    assert r.status_code == 401 and "no longer available" in r.json()["detail"]


def test_a_token_of_a_deleted_account_stops_working(client, admin_headers, make_user):
    uid, mine = make_user()
    from database import get_dynamodb
    get_dynamodb().Table(config.USERS_TABLE).delete_item(Key={"user_id": uid})
    assert client.get("/api/auth/me", headers=mine).status_code == 401
    assert client.get("/api/menus", headers=mine).status_code == 401  # a bad token is refused, not ignored


def test_the_environment_administrator_keeps_working_and_can_give_roles(client, admin_headers, make_user):
    uid, _ = make_user()
    assert client.post(f"/api/users/{uid}/roles", json={"role_id": "admin"}, headers=admin_headers).status_code == 201


# ------------------------------------------------------------------ tenants

def test_an_administrator_sees_and_changes_only_their_own_tenants_accounts(client, make_user):
    uid, _ = make_user("mine")
    other = user_service.create_user("theirs", "theirs@example.com", "correct horse battery", "other-tenant")["user_id"]
    here = bearer(forge())  # an administrator of this tenant
    there = bearer(forge(tenant_id="other-tenant"))
    assert [u["username"] for u in client.get("/api/users", headers=here).json()] == ["mine"]
    assert [u["username"] for u in client.get("/api/users", headers=there).json()] == ["theirs"]
    assert client.post(f"/api/users/{other}/roles", json={"role_id": "admin"}, headers=here).status_code == 404
    assert client.delete(f"/api/users/{other}/roles/user", headers=here).status_code == 404
    assert client.post(f"/api/users/{uid}/roles", json={"role_id": "admin"}, headers=there).status_code == 404
    assert user_service.roles_of(other) == ["user"] and user_service.roles_of(uid) == ["user"]


def test_a_database_administrator_of_one_tenant_cannot_reach_another(client, admin_headers, make_user):
    uid, boss = make_user("boss")
    client.post(f"/api/users/{uid}/roles", json={"role_id": "admin"}, headers=admin_headers)
    other = user_service.create_user("theirs", "theirs@example.com", "correct horse battery", "other-tenant")["user_id"]
    assert client.post(f"/api/users/{other}/roles", json={"role_id": "admin"}, headers=boss).status_code == 404
    assert "theirs" not in client.get("/api/users", headers=boss).text
