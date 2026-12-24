"""Regression tests from the code review: customer routes are for the default tenant only, customer ids
in the path are validated, /api/auth/me reuses the read of the account, and ::ffff:127.0.0.1 is local."""
from unittest import mock

import pytest
from fastapi.testclient import TestClient

import config
import customer_service
import main
import user_service
from test_auth import bearer, forge

FORM = {"name": "Alice", "email": "alice@example.com", "mobile": "9876543210"}
OTHER_TENANT = {"tenant_id": "another-tenant"}
ROUTES = [("post", "/customers"), ("get", "/customers"), ("get", "/customers/A1"),
          ("put", "/customers/A1"), ("delete", "/customers/A1")]


def client(address="127.0.0.1", host="localhost"):
    return TestClient(main.app, base_url=f"http://{host}", client=(address, 50000), raise_server_exceptions=False)


def call(who, method, path, headers):
    kwargs = {"data": FORM} if method in ("post", "put") else {}
    return getattr(who, method)(path, headers=headers, **kwargs)


@pytest.fixture()
def customer_spies():
    names = ("create_customer", "list_customers", "get_customer", "update_customer", "delete_customer")
    spies = [mock.patch.object(customer_service, name) for name in names]
    started = [spy.start() for spy in spies]
    yield started
    mock.patch.stopall()


# ------------------------------------------------------------------ customers are single-tenant

@pytest.mark.parametrize("method,path", ROUTES)
def test_an_administrator_of_another_tenant_is_refused_on_every_customer_route(
        resources, local_client, customer_spies, method, path):
    r = call(local_client, method, path, bearer(forge(**OTHER_TENANT)))
    assert r.status_code == 403 and "not available to this tenant" in r.json()["detail"]
    assert not any(spy.called for spy in customer_spies)  # nothing reached the customer data


@pytest.mark.parametrize("method,path", ROUTES)
def test_a_signed_out_visitor_is_still_401_not_403_on_customer_routes(resources, local_client, customer_spies, method, path):
    assert call(local_client, method, path, {}).status_code == 401


def test_the_default_tenant_administrator_still_uses_every_customer_route(resources, authed_client):
    made = authed_client.post("/customers", data={**FORM, "id": "A1"})
    assert made.status_code == 201
    assert authed_client.get("/customers").status_code == 200
    assert authed_client.get("/customers/A1").status_code == 200
    assert authed_client.put("/customers/A1", data={"name": "B"}).json()["name"] == "B"
    assert authed_client.delete("/customers/A1").status_code == 204


def test_another_tenants_administrator_cannot_read_or_change_what_the_default_tenant_stored(resources, authed_client, local_client):
    authed_client.post("/customers", data={**FORM, "id": "A1"})
    stranger = bearer(forge(**OTHER_TENANT))
    assert local_client.get("/customers/A1", headers=stranger).status_code == 403
    assert local_client.put("/customers/A1", data={"name": "Hacked"}, headers=stranger).status_code == 403
    assert local_client.delete("/customers/A1", headers=stranger).status_code == 403
    assert authed_client.get("/customers/A1").json()["name"] == "Alice"


def test_an_administrator_account_of_another_tenant_is_refused_too(resources, local_client, make_user, monkeypatch):
    """A database account whose tenant is not the default one (the tenant is in its token)."""
    user_id, _ = make_user("zed")
    user_service.assign_role(user_id, "admin")
    import jwt
    import time
    token = jwt.encode({"sub": "zed", "role": "admin", "tenant_id": "another-tenant", "uid": user_id,
                        "jti": "j1", "iatms": int(time.time() * 1000), "exp": int(time.time()) + 600},
                       config.AUTH_SECRET, algorithm="HS256")
    assert local_client.get("/customers", headers=bearer(token)).status_code == 403
    assert local_client.get("/api/menus", headers=bearer(token)).status_code == 200  # other routes are unchanged


def test_other_tenants_keep_their_menus_and_enquiries_routes(resources, local_client):
    stranger = bearer(forge(**OTHER_TENANT))
    assert local_client.get("/api/menus", headers=stranger).status_code == 200
    assert local_client.get("/api/inquiries", headers=stranger).status_code == 200


# ------------------------------------------------------------------ customer ids in the path

@pytest.mark.parametrize("bad", ["x" * 65, "x" * 3000, "a.b", "a%20b", "a b", "a;b", "caf%C3%A9"])
def test_a_malformed_customer_id_is_404_and_never_reaches_the_data(resources, authed_client, customer_spies, bad):
    assert authed_client.get(f"/customers/{bad}").status_code == 404
    assert authed_client.put(f"/customers/{bad}", data={"name": "B"}).status_code == 404
    assert authed_client.delete(f"/customers/{bad}").status_code == 404
    assert not any(spy.called for spy in customer_spies)


def test_a_malformed_id_is_404_even_when_aws_would_have_failed(resources, authed_client):
    with mock.patch.object(customer_service, "get_customer", side_effect=customer_service.AWSError("boom")):
        assert authed_client.get("/customers/" + "x" * 3000).status_code == 404
        assert authed_client.get("/customers/fine").status_code == 502  # a valid id still reaches it


@pytest.mark.parametrize("good", ["A1", "a_b-C", "x" * 64, "0" * 32, "1"])
def test_every_valid_customer_id_still_reaches_the_customer_data(resources, authed_client, customer_spies, good):
    customer_service.get_customer.side_effect = customer_service.CustomerNotFoundError("nope")
    assert authed_client.get(f"/customers/{good}").status_code == 404
    assert customer_service.get_customer.called


def test_ids_made_by_the_app_and_by_the_user_still_work_end_to_end(resources, authed_client):
    generated = authed_client.post("/customers", data=FORM).json()["id"]
    chosen = authed_client.post("/customers", data={**FORM, "email": "b@example.com", "id": "My_id-7"}).json()["id"]
    for customer_id in (generated, chosen):
        assert authed_client.get(f"/customers/{customer_id}").status_code == 200
        assert authed_client.put(f"/customers/{customer_id}", data={"name": "Renamed"}).status_code == 200
        assert authed_client.delete(f"/customers/{customer_id}").status_code == 204


# ------------------------------------------------------------------ /api/auth/me

def test_me_reads_the_account_only_once(local_client, make_user):
    _, headers = make_user("asha")
    reads = []
    real = user_service.get_user
    with mock.patch.object(user_service, "get_user", side_effect=lambda uid: (reads.append(uid), real(uid))[1]):
        r = local_client.get("/api/auth/me", headers=headers)
    assert r.status_code == 200 and r.json()["email"] == "asha@example.com"
    assert len(reads) == 1  # the check of the token already read it


def test_me_of_the_bootstrap_administrator_has_no_email(local_client, admin_headers):
    body = local_client.get("/api/auth/me", headers=admin_headers).json()
    assert body["email"] is None and body["user_id"] is None


def test_me_shows_roles_held_right_now(local_client, make_user, admin_headers):
    user_id, headers = make_user("asha")
    assert local_client.get("/api/auth/me", headers=headers).json()["roles"] == ["user"]
    user_service.assign_role(user_id, "admin")
    body = local_client.get("/api/auth/me", headers=headers).json()
    assert body["roles"] == ["admin", "user"] and body["role"] == "admin"


# ------------------------------------------------------------------ IPv4-mapped loopback

@pytest.mark.parametrize("address", ["::ffff:127.0.0.1", "::ffff:7f00:1", "127.0.0.1", "::1"])
def test_loopback_in_any_spelling_is_this_computer(resources, admin_headers, address):
    assert client(address).get("/customers", headers=admin_headers).status_code == 200


@pytest.mark.parametrize("address", ["::ffff:10.0.0.1", "::ffff:192.168.1.20", "::ffff:203.0.113.9",
                                     "::ffff:0a00:0001", "10.0.0.1", "not-an-address", ""])
def test_a_mapped_address_that_is_not_loopback_is_still_refused(resources, admin_headers, address):
    r = client(address).get("/customers", headers=admin_headers)
    assert r.status_code == 403 and "computer it runs on" in r.json()["detail"]


def test_a_mapped_loopback_from_a_proxy_or_another_host_name_is_still_refused(resources, admin_headers):
    assert client("::ffff:127.0.0.1").get("/health", headers={"X-Forwarded-For": "1.2.3.4"}).status_code == 403
    assert client("::ffff:127.0.0.1", host="evil.example").get("/health").status_code == 403
