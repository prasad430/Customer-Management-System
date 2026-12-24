"""Only this computer may use the API, and the customer routes need a signed-in administrator."""
from unittest import mock

import pytest
from fastapi.testclient import TestClient

import config
import customer_service
import main

FORM = {"name": "Alice", "email": "alice@example.com", "mobile": "9876543210"}
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32
ROUTES = [("get", "/customers"), ("get", "/customers/x"), ("post", "/customers"),
          ("put", "/customers/x"), ("delete", "/customers/x"), ("get", "/health"), ("get", "/docs")]


def client(host="localhost", address="127.0.0.1"):
    return TestClient(main.app, base_url=f"http://{host}", client=(address, 50000),
                      raise_server_exceptions=False)


def call(who, method, path, **headers):
    kwargs = {"data": FORM} if method in ("post", "put") else {}
    return getattr(who, method)(path, headers=headers, **kwargs)


@pytest.fixture()
def untouched():
    """Fail if any refused request still reached the customer data."""
    names = ("create_customer", "list_customers", "get_customer", "update_customer", "delete_customer")
    spies = [mock.patch.object(customer_service, name) for name in names]
    started = [spy.start() for spy in spies]
    yield
    mock.patch.stopall()
    assert not any(spy.called for spy in started)


def test_every_customer_operation_works_when_signed_in(resources, admin_headers):
    me = client()
    me.headers.update(admin_headers)
    created = me.post("/customers", data={**FORM, "id": "A1"}, files={"image": ("a.png", PNG, "image/png")})
    assert created.status_code == 201 and created.json()["image_url"]
    assert [c["id"] for c in me.get("/customers").json()["customers"]] == ["A1"]
    assert me.get("/customers/A1").status_code == 200
    assert me.put("/customers/A1", data={"name": "B"}).json()["name"] == "B"
    assert me.delete("/customers/A1").status_code == 204
    assert me.get("/health").json()["config"]["dynamodb_table"] == config.DYNAMODB_TABLE


@pytest.mark.parametrize("method,path", [r for r in ROUTES if r[1].startswith("/customers")])
def test_every_customer_operation_is_refused_without_signing_in(untouched, method, path):
    refused = call(client(), method, path)
    assert refused.status_code == 401 and refused.headers["www-authenticate"] == "Bearer"
    assert call(client(), method, path, Authorization="Bearer forged.token.value").status_code == 401


@pytest.mark.parametrize("host,address", [("127.0.0.1", "127.0.0.1"), ("[::1]", "::1")])
def test_every_spelling_of_this_computer_is_accepted(resources, admin_headers, host, address):
    assert client(host, address).get("/customers", headers=admin_headers).status_code == 200


@pytest.mark.parametrize("method,path", ROUTES)
def test_other_computers_are_refused(untouched, method, path):
    refused = call(client("192.168.1.10", "192.168.1.20"), method, path)
    assert refused.status_code == 403 and "computer it runs on" in refused.json()["detail"]
    assert call(client(address="203.0.113.9"), method, path).status_code == 403


@pytest.mark.parametrize("header", ["X-Forwarded-For", "X-Real-IP", "X-Forwarded-Host", "Forwarded"])
def test_requests_through_a_proxy_or_tunnel_are_refused(untouched, header):
    assert call(client(), "get", "/customers", **{header: "203.0.113.9"}).status_code == 403


@pytest.mark.parametrize("method,path", ROUTES)
def test_a_website_pointing_its_own_name_here_is_refused(untouched, method, path):
    """DNS rebinding: the connection is local, but the Host header gives it away."""
    assert call(client("evil.example"), method, path).status_code == 403
    assert call(client("localhost.evil.example"), method, path).status_code == 403


@pytest.mark.parametrize("method,path", ROUTES)
def test_pages_of_other_websites_are_refused(untouched, method, path):
    for origin in ("https://evil.example", "null"):
        assert call(client(), method, path, Origin=origin).status_code == 403


def test_the_app_itself_is_allowed_across_ports_without_cookies(resources, admin_headers):
    answer = client().get("/customers", headers={"Origin": "http://localhost:5173", **admin_headers})
    assert answer.status_code == 200
    assert answer.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "access-control-allow-credentials" not in answer.headers


@pytest.mark.parametrize("method,path", [("get", "/auth/status"), ("post", "/auth/login"),
                                         ("post", "/auth/logout")])
def test_the_sign_in_routes_are_gone(method, path):
    assert getattr(client(), method)(path).status_code == 404


def test_an_allow_everyone_origin_setting_is_ignored():
    assert config.parse_origins("*, http://localhost:5173 ,") == ["http://localhost:5173"]


def test_the_browser_may_send_the_authorization_header_from_the_app(resources):
    preflight = client().options("/customers", headers={
        "Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization"})
    assert preflight.status_code == 200
    assert "authorization" in preflight.headers["access-control-allow-headers"].lower()
