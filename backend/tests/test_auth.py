"""Administrator sign-in: passwords, tokens, lockout."""
import time

import jwt
import pytest

import auth
import config
from conftest import ADMIN_HASH, ADMIN_PASSWORD, ADMIN_USER


def login(client, username=ADMIN_USER, password=ADMIN_PASSWORD):
    return client.post("/api/auth/login", json={"username": username, "password": password})


def forge(**claims):
    base = {"sub": ADMIN_USER, "role": "admin", "tenant_id": config.DEFAULT_TENANT_ID,
            "exp": int(time.time()) + 600}
    return jwt.encode({**base, **claims}, config.AUTH_SECRET, algorithm="HS256")


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def test_password_hash_verifies_only_the_right_password():
    stored = auth.hash_password("a long password", iterations=1000)
    assert "a long password" not in stored
    assert auth.verify_password("a long password", stored)
    assert not auth.verify_password("another one", stored)


def test_two_hashes_of_one_password_differ_by_salt():
    assert auth.hash_password("same password", iterations=1000) != auth.hash_password("same password", iterations=1000)


@pytest.mark.parametrize("junk", ["", "plain", "a$b$c$d", "pbkdf2_sha256$x$!!$!!", "md5$1$aa$bb"])
def test_a_malformed_stored_hash_never_verifies(junk):
    assert auth.verify_password("anything", junk) is False


def test_login_returns_a_token_for_the_admin(local_client):
    r = login(local_client)
    assert r.status_code == 200
    body = r.json()
    assert body["token_type"] == "bearer" and body["role"] == "admin"
    assert body["tenant_id"] == config.DEFAULT_TENANT_ID and body["username"] == ADMIN_USER
    assert r.headers["cache-control"] == "no-store"
    assert "password" not in r.text.lower()


def test_login_token_works_on_me(local_client, admin_headers):
    r = local_client.get("/api/auth/me", headers=admin_headers)
    assert r.status_code == 200 and r.json()["username"] == ADMIN_USER


@pytest.mark.parametrize("username, password", [
    (ADMIN_USER, "wrong"), ("someone-else", ADMIN_PASSWORD), ("", ""), (ADMIN_USER.upper(), ADMIN_PASSWORD),
])
def test_wrong_credentials_are_refused_with_one_message(local_client, username, password):
    r = login(local_client, username, password)
    assert r.status_code == 401
    assert r.json()["detail"] == "Incorrect username or password."


def test_login_rejects_a_malformed_body(local_client):
    assert local_client.post("/api/auth/login", json={"username": "x"}).status_code == 422
    assert local_client.post("/api/auth/login", json={"username": "x", "password": "y", "role": "admin"}).status_code == 422


def test_five_wrong_passwords_lock_the_account_even_for_the_right_one(local_client):
    for _ in range(auth.MAX_FAILURES):
        assert login(local_client, password="wrong").status_code == 401
    r = login(local_client)
    assert r.status_code == 429 and "Retry-After" in r.headers


def test_a_good_login_clears_earlier_failures(local_client):
    for _ in range(auth.MAX_FAILURES - 1):
        login(local_client, password="wrong")
    assert login(local_client).status_code == 200
    for _ in range(auth.MAX_FAILURES - 1):
        assert login(local_client, password="wrong").status_code == 401


def test_me_without_a_token_is_401(local_client):
    r = local_client.get("/api/auth/me")
    assert r.status_code == 401 and r.headers["www-authenticate"] == "Bearer"


def test_garbage_and_wrongly_signed_tokens_are_401(local_client):
    for header in ["Bearer nonsense", "Basic abc", "Bearer "]:
        assert local_client.get("/api/auth/me", headers={"Authorization": header}).status_code == 401
    wrong_key = jwt.encode({"sub": "x", "role": "admin", "tenant_id": "t", "exp": int(time.time()) + 99},
                           "k" * 40, algorithm="HS256")
    assert local_client.get("/api/auth/me", headers=bearer(wrong_key)).status_code == 401


def test_an_expired_token_is_401_with_a_clear_message(local_client):
    r = local_client.get("/api/auth/me", headers=bearer(forge(exp=int(time.time()) - 5)))
    assert r.status_code == 401 and "expired" in r.json()["detail"].lower()


def test_a_token_without_expiry_is_refused(local_client):
    token = jwt.encode({"sub": "x", "role": "admin", "tenant_id": "t"}, config.AUTH_SECRET, algorithm="HS256")
    assert local_client.get("/api/auth/me", headers=bearer(token)).status_code == 401


def test_the_none_algorithm_is_refused(local_client):
    token = jwt.encode({"sub": "x", "role": "admin", "tenant_id": "t", "exp": int(time.time()) + 99},
                       None, algorithm="none")
    assert local_client.get("/api/auth/me", headers=bearer(token)).status_code == 401


def test_a_signed_token_for_another_role_is_403(local_client):
    r = local_client.get("/api/auth/me", headers=bearer(forge(role="viewer")))
    assert r.status_code == 403


def test_sign_in_is_unavailable_until_the_admin_is_set_up(local_client, monkeypatch):
    monkeypatch.setattr(config, "ADMIN_PASSWORD_HASH", None)
    assert login(local_client).status_code == 503
    assert local_client.get("/api/auth/me", headers={"Authorization": "Bearer x"}).status_code == 503


def test_a_short_secret_counts_as_not_set_up(monkeypatch):
    monkeypatch.setattr(config, "AUTH_SECRET", "short")
    assert not auth.is_configured()


def test_the_stored_hash_is_not_the_password():
    assert ADMIN_PASSWORD not in ADMIN_HASH


def test_health_shows_settings_only_to_an_administrator_and_never_a_secret(local_client, admin_headers):
    public = local_client.get("/health").json()
    assert public["status"] == "ok" and "config" not in public
    assert config.S3_BUCKET not in str(public) and config.AWS_REGION not in str(public)

    private = local_client.get("/health", headers=admin_headers).json()
    assert private["config"]["admin_configured"] is True
    assert config.AUTH_SECRET not in str(private) and ADMIN_HASH not in str(private)


def test_health_with_a_bad_token_is_refused(local_client):
    assert local_client.get("/health", headers={"Authorization": "Bearer junk"}).status_code == 401
