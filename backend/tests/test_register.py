"""Accounts: Register, signing in by username or email, passwords, and what a regular user may not do."""
import jwt
import pytest

import auth
import config
import main
import user_service
from conftest import ADMIN_PASSWORD, ADMIN_USER
from test_auth import bearer, forge, login

PASSWORD = "correct horse battery"
NEW = {"username": "asha", "email": "Asha.Rao@Example.com", "password": PASSWORD}


@pytest.fixture()
def client(local_client, resources):
    return local_client


def register(client, **body):
    return client.post("/api/auth/register", json={**NEW, **body})


def table(name):
    from database import get_dynamodb
    return get_dynamodb().Table(name)


def stored(user_id):
    return table(config.USERS_TABLE).get_item(Key={"user_id": user_id}).get("Item")


def account(username="asha"):
    return next((u for u in user_service.list_users(config.DEFAULT_TENANT_ID) if u["username"] == username), None)


def user_headers(client, username="asha", password=PASSWORD):
    assert register(client).status_code == 201
    r = login(client, username, password)
    assert r.status_code == 200, r.text
    return bearer(r.json()["access_token"])


# ------------------------------------------------------------------ registering

def test_a_visitor_can_register_without_signing_in(client):
    r = register(client)
    assert r.status_code == 201
    assert r.json()["username"] == "asha" and r.json()["email"] == "asha.rao@example.com"
    assert "sign in" in r.json()["message"].lower()
    assert r.headers["cache-control"] == "no-store"


def test_the_response_never_contains_the_password_or_its_hash(client):
    text = register(client).text.lower()
    assert PASSWORD not in text and "pbkdf2" not in text and "hash" not in text


def test_the_account_is_stored_with_every_field_and_only_a_salted_hash(client):
    register(client)
    user = account()
    raw = stored(user["user_id"])
    assert set(raw) == {"user_id", "item_type", "tenant_id", "username", "email", "password_hash", "status",
                        "created_at", "updated_at"}
    assert raw["username"] == "asha" and raw["email"] == "asha.rao@example.com"
    assert raw["status"] == "active" and raw["tenant_id"] == config.DEFAULT_TENANT_ID
    assert raw["created_at"] == raw["updated_at"] and len(raw["user_id"]) == 32
    assert PASSWORD not in str(raw)
    assert raw["password_hash"].startswith("pbkdf2_sha256$")
    assert auth.verify_password(PASSWORD, raw["password_hash"])
    assert not auth.verify_password(PASSWORD + "x", raw["password_hash"])


def test_two_accounts_with_the_same_password_get_different_hashes(client):
    register(client)
    register(client, username="ravi", email="ravi@example.com")
    assert stored(account()["user_id"])["password_hash"] != stored(account("ravi")["user_id"])["password_hash"]


def test_the_new_account_gets_the_user_role_and_the_roles_exist(client):
    register(client)
    user = account()
    assert user["roles"] == ["user"]
    held = table(config.USER_ROLES_TABLE).get_item(Key={"user_id": user["user_id"], "role_id": "user"})["Item"]
    assert set(held) == {"user_role_id", "user_id", "role_id", "assigned_at"} and len(held["user_role_id"]) == 32
    roles = {r["role_id"]: r for r in table(config.ROLES_TABLE).scan_all()}
    assert set(roles) == {"admin", "user"}
    assert all(set(r) == {"role_id", "role_name", "description", "created_at"} for r in roles.values())
    assert roles["admin"]["role_name"] == "admin" and roles["user"]["description"]


def test_roles_are_created_once_and_never_overwritten(client):
    register(client)
    created = {r["role_id"]: r["created_at"] for r in table(config.ROLES_TABLE).scan_all()}
    user_service.reset_cache()
    register(client, username="ravi", email="ravi@example.com")
    assert {r["role_id"]: r["created_at"] for r in table(config.ROLES_TABLE).scan_all()} == created


def test_the_same_email_cannot_register_twice_whatever_the_capitals(client):
    assert register(client).status_code == 201
    again = register(client, username="other", email="ASHA.RAO@example.COM", password="another long password")
    assert again.status_code == 409 and "email already exists" in again.json()["detail"]
    assert account("other") is None
    assert login(client, "asha", PASSWORD).status_code == 200
    assert login(client, "asha", "another long password").status_code == 401


def test_the_same_username_cannot_register_twice_whatever_the_capitals(client):
    assert register(client).status_code == 201
    again = register(client, username="ASHA", email="someone@example.com")
    assert again.status_code == 409 and "username is taken" in again.json()["detail"]
    assert user_service.find_by_identifier("someone@example.com") is None


def test_a_refused_registration_leaves_nothing_behind(client):
    register(client)
    register(client, username="fresh", email="asha.rao@example.com")  # the email is taken
    # the whole write was refused together: "fresh" was not claimed, so it can still be used
    assert user_service.find_by_identifier("fresh") is None
    assert register(client, username="fresh", email="fresh@example.com").status_code == 201


def test_the_database_itself_refuses_a_second_account_for_one_email_or_username(resources):
    user_service.create_user("a", "a@example.com", PASSWORD, "t")
    for username, email in [("b", "A@example.com"), ("A", "b@example.com")]:
        with pytest.raises(user_service.UserExistsError):
            user_service.create_user(username, email, PASSWORD, "t")
    assert len(user_service.list_users("t")) == 1


def test_the_administrators_name_cannot_be_registered(client, monkeypatch):
    monkeypatch.setattr(config, "ADMIN_USERNAME", "Boss@Example.com")
    assert register(client, email="boss@example.com").status_code == 409
    monkeypatch.setattr(config, "ADMIN_USERNAME", "boss")
    assert register(client, username="BOSS").status_code == 409
    assert account("BOSS") is None


@pytest.mark.parametrize("field, value", [
    ("username", ""), ("username", "ab"), ("username", "x" * 33), ("username", "has space"),
    ("username", "a@b.com"), ("username", "-leading"), ("username", ".dot"), ("username", "bad\x00name"),
    ("username", "<script>"), ("username", "name'; DROP"),
    ("email", "not-an-email"), ("email", ""), ("email", "a@" + "b" * 200 + ".com"),
    ("password", ""), ("password", "short"), ("password", "elevenchars"),
    ("password", "x" * 129), ("password", "aaaaaaaaaaaaaaaa"),
    ("password", "asha.rao@example.com"), ("password", "ASHA.RAO@EXAMPLE.COM"),
])
def test_bad_details_are_refused_and_nothing_is_stored(client, field, value):
    r = register(client, **{field: value})
    assert r.status_code == 422, r.text
    assert user_service.list_users(config.DEFAULT_TENANT_ID) == []


def test_the_password_may_not_be_the_username(client):
    assert register(client, username="longusername1", password="LongUsername1").status_code == 422


def test_details_at_the_limits_are_accepted(client):
    assert register(client, username="abc", email="a@example.com", password="abcd1234efgh").status_code == 201
    assert register(client, username="a" + "b" * 31, email="b@example.com", password="ab12" * 32).status_code == 201
    assert register(client, username="x.y_z-1", email="c@example.com").status_code == 201


@pytest.mark.parametrize("missing", ["username", "email", "password"])
def test_every_field_is_required(client, missing):
    body = {k: v for k, v in NEW.items() if k != missing}
    assert client.post("/api/auth/register", json=body).status_code == 422


@pytest.mark.parametrize("extra", [{"role": "admin"}, {"roles": ["admin"]}, {"tenant_id": "other"},
                                   {"status": "active"}, {"user_id": "mine"}, {"name": "x"}])
def test_a_visitor_cannot_choose_a_role_or_any_other_field(client, extra):
    assert register(client, **extra).status_code == 422
    assert account() is None


def test_a_password_is_not_trimmed_and_may_contain_spaces(client):
    spaced = "  spaces at both ends  "
    assert register(client, password=spaced).status_code == 201
    assert login(client, "asha", spaced).status_code == 200
    assert login(client, "asha", spaced.strip()).status_code == 401


def test_form_filling_programs_get_a_reply_but_nothing_is_stored(client):
    assert register(client, website="http://spam.example").status_code == 201
    assert account() is None


def test_registering_is_limited_per_computer(client):
    for i in range(10):
        assert register(client, username=f"user{i}", email=f"user{i}@example.com").status_code == 201
    r = register(client, username="user11", email="user11@example.com")
    assert r.status_code == 429 and r.headers["retry-after"] == "600"
    assert account("user11") is None


def test_registering_works_before_the_administrator_is_set_up(client, monkeypatch):
    monkeypatch.setattr(config, "ADMIN_USERNAME", None)
    assert register(client).status_code == 201


def test_missing_tables_are_reported_clearly(local_client):
    r = register(local_client)  # no `resources`: the tables do not exist
    assert r.status_code == 502 and "table not found" in r.json()["detail"].lower()
    assert PASSWORD not in r.text


# ------------------------------------------------------------------ signing in

def test_an_account_signs_in_with_its_username_or_its_email(client):
    register(client)
    for identifier in ["asha", "ASHA", "  asha ", "asha.rao@example.com", "ASHA.RAO@EXAMPLE.COM"]:
        r = login(client, identifier, PASSWORD)
        assert r.status_code == 200, identifier
        body = r.json()
        assert body["role"] == "user" and body["roles"] == ["user"] and body["username"] == "asha"
        assert body["name"] == "asha" and body["tenant_id"] == config.DEFAULT_TENANT_ID
        assert PASSWORD not in r.text and "hash" not in r.text.lower()


def test_wrong_credentials_get_one_answer_whoever_they_are_for(client):
    register(client)
    answers = [login(client, "asha", "not the password"), login(client, "nobody", PASSWORD),
               login(client, "nobody@example.com", PASSWORD), login(client, "asha.rao@example.com", "nope nope nope")]
    assert {a.status_code for a in answers} == {401}
    assert len({a.text for a in answers}) == 1


def test_an_account_is_locked_out_after_five_wrong_passwords(client):
    register(client)
    for _ in range(auth.MAX_FAILURES):
        assert login(client, "asha", "wrong password!").status_code == 401
    r = login(client, "asha", PASSWORD)
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0


def test_a_disabled_account_cannot_sign_in(client):
    register(client)
    raw = stored(account()["user_id"])
    table(config.USERS_TABLE).put_item(Item={**raw, "status": "disabled"})
    assert login(client, "asha", PASSWORD).status_code == 403
    assert login(client, "asha", "wrong password!").status_code == 401  # a wrong password learns nothing


def test_the_administrator_still_signs_in_with_the_environment_username(client):
    register(client)
    r = login(client, ADMIN_USER, ADMIN_PASSWORD)
    assert r.status_code == 200 and r.json()["role"] == "admin" and r.json()["roles"] == ["admin"]
    assert login(client, ADMIN_USER, PASSWORD).status_code == 401
    assert login(client, "asha", ADMIN_PASSWORD).status_code == 401


def test_the_administrator_signs_in_even_when_the_account_tables_do_not_exist(local_client):
    assert login(local_client, ADMIN_USER, ADMIN_PASSWORD).status_code == 200
    assert login(local_client, "nobody@example.com", PASSWORD).status_code == 401  # not a server error


def test_sign_in_is_off_until_the_administrator_is_set_up(client, monkeypatch):
    register(client)
    monkeypatch.setattr(config, "ADMIN_PASSWORD_HASH", None)
    assert login(client, "asha", PASSWORD).status_code == 503


def test_an_account_of_another_tenant_cannot_sign_in_here_with_the_tenants_rules(client):
    user_service.create_user("zed", "zed@example.com", PASSWORD, "other-tenant")
    r = login(client, "zed", PASSWORD)
    assert r.status_code == 200 and r.json()["tenant_id"] == "other-tenant"  # it keeps its own tenant


# ------------------------------------------------------------------ who am I, and sign out

def test_me_and_sign_out(client):
    headers = user_headers(client)
    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    body = me.json()
    assert body["username"] == "asha" and body["email"] == "asha.rao@example.com" and body["role"] == "user"
    assert body["roles"] == ["user"] and body["tenant_id"] == config.DEFAULT_TENANT_ID and len(body["user_id"]) == 32
    assert "password" not in me.text.lower()
    assert client.post("/api/auth/logout", headers=headers).status_code == 204
    assert client.get("/api/auth/me", headers=headers).status_code == 401  # the token no longer works


def test_me_for_the_environment_administrator(client, admin_headers):
    body = client.get("/api/auth/me", headers=admin_headers).json()
    assert body["username"] == ADMIN_USER and body["role"] == "admin" and body["user_id"] is None


def test_me_and_logout_need_a_token_and_a_known_role(client):
    assert client.get("/api/auth/me").status_code == 401
    assert client.post("/api/auth/logout").status_code == 401
    assert client.get("/api/auth/me", headers=bearer(forge(role="viewer"))).status_code == 403
    assert client.post("/api/auth/logout", headers=bearer(forge(role="viewer"))).status_code == 403


# ------------------------------------------------------------------ what a regular user may not do

def test_a_regular_user_token_opens_nothing_that_is_for_administrators(client):
    headers = user_headers(client)
    menu = {"menu_name": "X", "menu_url": "/x"}
    calls = [
        client.get("/customers", headers=headers),
        client.get("/customers/abc", headers=headers),
        client.post("/customers", data={"name": "N", "email": "n@example.com", "mobile": "9990364345"}, headers=headers),
        client.put("/customers/abc", data={"name": "N"}, headers=headers),
        client.delete("/customers/abc", headers=headers),
        client.post("/api/menus", json=menu, headers=headers),
        client.put("/api/menus/abc", json={"menu_name": "H"}, headers=headers),
        client.delete("/api/menus/abc", headers=headers),
        client.get("/api/inquiries", headers=headers),
        client.put("/api/inquiries/abc", json={"status": "handled"}, headers=headers),
        client.delete("/api/inquiries/abc", headers=headers),
        client.get("/api/users", headers=headers),
        client.get("/api/roles", headers=headers),
        client.post("/api/users/abc/roles", json={"role_id": "admin"}, headers=headers),
        client.delete("/api/users/abc/roles/admin", headers=headers),
    ]
    assert [r.status_code for r in calls] == [403] * len(calls)


def test_a_regular_user_sees_only_what_the_public_sees(client, admin_headers):
    client.post("/api/menus", json={"menu_name": "Shown", "menu_url": "/shown"}, headers=admin_headers)
    client.post("/api/menus", json={"menu_name": "Hidden", "menu_url": "/hidden", "status": "inactive"}, headers=admin_headers)
    headers = user_headers(client)
    for h in ({}, headers):
        assert [m["menu_name"] for m in client.get("/api/menus", headers=h).json()] == ["Shown"]
    assert client.get("/health", headers=headers).json().get("config") is None  # no settings for a regular user


def test_a_regular_user_cannot_turn_their_token_into_an_admin_token(client):
    token = user_headers(client)["Authorization"].split()[1]
    tampered = token[:-4] + ("AAAA" if not token.endswith("AAAA") else "BBBB")
    assert client.get("/customers", headers=bearer(tampered)).status_code == 401
    forged = jwt.encode({"sub": "asha", "role": "admin", "tenant_id": config.DEFAULT_TENANT_ID,
                         "exp": 9999999999}, "guessed-secret-guessed-secret-guessed-1", algorithm="HS256")
    assert client.get("/customers", headers=bearer(forged)).status_code == 401


def test_a_token_that_only_claims_the_admin_role_is_not_trusted_for_an_account(client):
    """The role written inside the token is not what authorizes: the database is asked."""
    headers = user_headers(client)
    uid = account()["user_id"]
    claimed = bearer(forge(sub="asha", uid=uid, role="admin", roles=["admin"]))  # signed with the real secret
    assert client.get("/customers", headers=claimed).status_code == 403
    assert client.get("/api/users", headers=claimed).status_code == 403
    assert client.get("/api/auth/me", headers=claimed).json()["role"] == "user"
    assert headers  # the real token of the same account is a regular user's too


def test_the_settings_shown_to_administrators_name_the_account_tables(client, admin_headers):
    info = client.get("/health", headers=admin_headers).json()["config"]
    assert (info["users_table"], info["roles_table"], info["user_roles_table"]) == ("TestUsers", "TestRoles", "TestUserRoles")
    assert "users_table" not in client.get("/health").text
