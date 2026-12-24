"""Sign-out, response headers, lockout memory, and the rule that customers need a sign-in."""
import time

import pytest

import auth
import config
from test_auth import bearer, forge, login


def test_signing_out_revokes_the_token_everywhere(local_client, admin_headers):
    assert local_client.get("/api/auth/me", headers=admin_headers).status_code == 200
    assert local_client.post("/api/auth/logout", headers=admin_headers).status_code == 204
    for path in ("/api/auth/me", "/api/menus", "/customers", "/api/inquiries"):
        r = local_client.get(path, headers=admin_headers)
        assert r.status_code == 401 and "signed out" in r.json()["detail"], path
    # signing in again gives a working, different token
    again = login(local_client).json()["access_token"]
    assert local_client.get("/api/auth/me", headers=bearer(again)).status_code == 200


def test_signing_out_one_token_leaves_another_session_alone(local_client, admin_headers):
    other = {"Authorization": f"Bearer {login(local_client).json()['access_token']}"}
    local_client.post("/api/auth/logout", headers=admin_headers)
    assert local_client.get("/api/auth/me", headers=other).status_code == 200


def test_logout_without_a_token_is_401(local_client):
    assert local_client.post("/api/auth/logout").status_code == 401


def test_every_token_carries_an_id_and_an_expiry(local_client):
    import jwt
    token = login(local_client).json()["access_token"]
    claims = jwt.decode(token, config.AUTH_SECRET, algorithms=["HS256"])
    assert claims["jti"] and claims["exp"] - claims["iat"] == config.AUTH_TOKEN_TTL_MINUTES * 60
    assert claims["role"] == "admin" and claims["tenant_id"] == config.DEFAULT_TENANT_ID


def test_the_revoked_list_forgets_tokens_that_have_expired_anyway():
    auth._revoked["old"] = time.time() - 5
    auth._revoked["live"] = time.time() + 500
    assert auth._is_revoked("live") and not auth._is_revoked("old")
    assert "old" not in auth._revoked


def test_lockout_memory_stays_bounded_for_made_up_usernames(local_client, monkeypatch):
    monkeypatch.setattr(auth, "_MAX_TRACKED_NAMES", 20)
    monkeypatch.setattr(auth, "LOCKOUT_SECONDS", 0)  # every earlier failure is already stale
    for n in range(60):
        login(local_client, username=f"nobody{n}", password="x")
    assert len(auth._failures) <= 22


@pytest.mark.parametrize("path", ["/health", "/api/menus", "/customers", "/api/auth/me"])
def test_responses_carry_safe_headers(local_client, admin_headers, path):
    r = local_client.get(path, headers=admin_headers)
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["referrer-policy"] == "no-referrer"


@pytest.mark.parametrize("path", ["/customers", "/api/auth/me", "/api/inquiries"])
def test_private_answers_are_never_cached(local_client, admin_headers, resources, path):
    assert local_client.get(path, headers=admin_headers).headers["cache-control"] == "no-store"


def test_the_customer_list_is_unreachable_with_a_token_of_the_wrong_role(local_client, resources):
    assert local_client.get("/customers", headers=bearer(forge(role="viewer"))).status_code == 403
    assert local_client.post("/customers", data={"name": "A", "email": "a@b.co", "mobile": "12345678"},
                             headers=bearer(forge(role="viewer"))).status_code == 403


def test_a_customer_cannot_be_created_changed_or_deleted_without_a_token(local_client, resources, authed_client):
    made = authed_client.post("/customers", data={"name": "Keep", "email": "k@b.co", "mobile": "12345678"}).json()
    anonymous = type(local_client)(local_client.app, base_url="http://localhost", client=("127.0.0.1", 5))
    assert anonymous.post("/customers", data={"name": "X", "email": "x@b.co", "mobile": "12345678"}).status_code == 401
    assert anonymous.put(f"/customers/{made['id']}", data={"name": "Hacked"}).status_code == 401
    assert anonymous.delete(f"/customers/{made['id']}").status_code == 401
    assert authed_client.get(f"/customers/{made['id']}").json()["name"] == "Keep"


def test_a_signed_out_server_hides_customer_images_too(local_client, resources, authed_client):
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 32
    made = authed_client.post("/customers", data={"name": "P", "email": "p@b.co", "mobile": "12345678"},
                              files={"image": ("p.png", png, "image/png")}).json()
    assert made["image_url"]
    anonymous = type(local_client)(local_client.app, base_url="http://localhost", client=("127.0.0.1", 6))
    assert anonymous.get("/customers").status_code == 401
    assert "image_url" not in anonymous.get("/customers").text
