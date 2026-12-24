"""Shared test setup: tests never read backend/.env and never reach real AWS."""
import base64
import hashlib
import os
import secrets
import socket
import sys
from pathlib import Path

import dotenv

# A second line of defence behind moto and the fake credentials below: any
# connection that would leave this machine fails. tests/e2e_server.py imports
# this module, so the browser tests are covered too.
_connect = socket.socket.connect


def _connect_locally_only(sock, address):
    if isinstance(address, tuple) and address[0] not in ("127.0.0.1", "::1", "localhost"):
        raise RuntimeError(f"Tests must not connect to {address}")
    return _connect(sock, address)


socket.socket.connect = _connect_locally_only

# The administrator every test signs in as. The password is new on every run (or handed in
# by the browser-test runner), so no fixed credential exists anywhere. Few PBKDF2 rounds keep
# logins fast; the hash says how many it used, so the real code checks it like any other.
ADMIN_USER = "test-admin"
ADMIN_PASSWORD = os.environ.get("E2E_ADMIN_PASSWORD") or secrets.token_urlsafe(16)
_salt = b"0123456789abcdef"
ADMIN_HASH = "$".join([
    "pbkdf2_sha256", "1000", base64.b64encode(_salt).decode(),
    base64.b64encode(hashlib.pbkdf2_hmac("sha256", ADMIN_PASSWORD.encode(), _salt, 1000)).decode(),
])

# must happen before `config` is imported anywhere
dotenv.load_dotenv = lambda *args, **kwargs: False
for name in list(os.environ):
    if name.startswith(("AWS_", "ADMIN_", "AUTH_", "EMAIL_", "SES_")) or name in ("S3_BUCKET", "MENUS_TABLE", "INQUIRIES_TABLE", "CONTENT_TABLE", "USERS_TABLE", "ROLES_TABLE", "USER_ROLES_TABLE", "DEFAULT_TENANT_ID"):
        del os.environ[name]
os.environ.update(
    AWS_ACCESS_KEY_ID="testing",
    AWS_SECRET_ACCESS_KEY="testing",
    AWS_REGION="us-east-1",
    AWS_SHARED_CREDENTIALS_FILE=os.devnull,
    AWS_CONFIG_FILE=os.devnull,
    AWS_EC2_METADATA_DISABLED="true",
    DYNAMODB_TABLE="TestCustomers",
    MENUS_TABLE="TestMenus",
    INQUIRIES_TABLE="TestInquiries",
    CONTENT_TABLE="TestContent",
    USERS_TABLE="TestUsers",
    ROLES_TABLE="TestRoles",
    USER_ROLES_TABLE="TestUserRoles",
    DEFAULT_TENANT_ID="test-tenant",
    ADMIN_USERNAME=ADMIN_USER,
    ADMIN_PASSWORD_HASH=ADMIN_HASH,
    AUTH_SECRET="test-secret-test-secret-test-secret-0123",
    S3_BUCKET="test-customer-bucket",
    EMAIL_SENDER="SS Home Stay <no-reply@example.test>",  # a sender the mock SES is told to trust (isolated_aws)
)

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

import auth
import create_resources
import database
import main
import reset_api
import user_service


def trust_sender() -> None:
    """Tell the mock Amazon SES that the app's sender address is verified, as it must be in a real account."""
    import config
    sender = config.EMAIL_SENDER.rsplit("<", 1)[-1].rstrip(">").strip()
    # A client of its own: the app's shared session must stay unbuilt until a test asks for it
    # (test_aws_clients counts how often it is built). The mock AWS is shared by every client.
    import boto3
    boto3.client("sesv2", region_name=config.SES_REGION).create_email_identity(EmailIdentity=sender)


class Mailbox:
    """What the mock Amazon SES was asked to send (the browser tests and the pytest tests read the emailed code here)."""

    @staticmethod
    def _sent():
        import config
        from moto.core import DEFAULT_ACCOUNT_ID
        from moto.ses import ses_backends
        return ses_backends[DEFAULT_ACCOUNT_ID][config.SES_REGION].sent_messages

    def to(self, address: str) -> list:
        return [m for m in self._sent() if address.lower() in [a.lower() for a in m.destinations["ToAddresses"]]]

    def code_for(self, address: str) -> str:
        """The six digits in the newest message to this address (the mock keeps the HTML part, where the
        code stands alone in its own paragraph)."""
        import re
        for message in reversed(self.to(address)):
            found = re.search(r">(\d{6})<", message.body)
            if found:
                return found.group(1)
        raise AssertionError("No reset code was emailed to this address.")


@pytest.fixture(autouse=True)
def isolated_aws():
    """Every test runs inside an in-memory AWS, so a stray call cannot escape."""
    with mock_aws():
        database.reset_clients()
        trust_sender()
        yield
        database.reset_clients()


@pytest.fixture()
def mailbox():
    return Mailbox()


@pytest.fixture(autouse=True)
def fresh_login_limits(monkeypatch):
    monkeypatch.setattr(auth, "_ITERATIONS", 1000)  # fast password hashing: the hash records its own count
    auth._decoy_hash.cache_clear()
    user_service.reset_cache()
    auth.reset_failures()
    main._register_limit.reset()
    reset_api.reset_limits()
    yield
    auth.reset_failures()
    main._register_limit.reset()
    reset_api.reset_limits()


@pytest.fixture()
def resources():
    """Empty mock customers, menus, enquiries, account and role tables (with the admin and user roles), and a versioned bucket."""
    create_resources.create_table()
    create_resources.create_menus_table()
    create_resources.create_inquiries_table()
    create_resources.create_content_table()
    create_resources.create_auth_tables()
    create_resources.create_bucket()


@pytest.fixture()
def local_client():
    """A browser on this computer."""
    return TestClient(main.app, base_url="http://localhost", client=("127.0.0.1", 50000),
                      raise_server_exceptions=False)


@pytest.fixture()
def admin_headers(local_client):
    """The Authorization header of a signed-in administrator."""
    r = local_client.post("/api/auth/login", json={"username": ADMIN_USER, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture()
def authed_client(local_client, admin_headers):
    """A browser on this computer with an administrator signed in (the customer pages need one)."""
    local_client.headers.update(admin_headers)
    return local_client


@pytest.fixture()
def make_user(local_client, resources):
    """Register an account through the API and sign it in; returns (user_id, Authorization header)."""
    def make(username="asha", email=None, password="correct horse battery"):
        email = email or f"{username}@example.com"
        r = local_client.post("/api/auth/register", json={"username": username, "email": email, "password": password})
        assert r.status_code == 201, r.text
        login = local_client.post("/api/auth/login", json={"username": username, "password": password})
        assert login.status_code == 200, login.text
        user = next(u for u in user_service.list_users(config_tenant()) if u["username"] == username)
        return user["user_id"], {"Authorization": f"Bearer {login.json()['access_token']}"}
    return make


def config_tenant():
    import config
    return config.DEFAULT_TENANT_ID
