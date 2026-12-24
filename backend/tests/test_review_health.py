"""/health tells everybody whether the API and DynamoDB are up, and nothing else. The settings (region,
table names, bucket name) and the name of an AWS error go only to an administrator of the default tenant."""
import pytest

import config
import database
from test_auth import bearer, forge

INFRASTRUCTURE = ("TestCustomers", "TestMenus", "TestInquiries", "TestUsers", "TestRoles", "TestUserRoles",
                  "test-customer-bucket", "us-east-1", "aws_region", "s3_bucket", "dynamodb_table")


def assert_nothing_about_the_infrastructure(body: dict):
    text = str(body)
    assert "config" not in body
    for detail in INFRASTRUCTURE:
        assert detail not in text, detail


@pytest.fixture()
def client(local_client, resources):
    return local_client


def test_a_visitor_gets_only_the_short_answer(client):
    body = client.get("/health").json()
    assert body == {"status": "ok", "dynamodb": "connected"}
    assert_nothing_about_the_infrastructure(body)


def test_a_regular_user_gets_only_the_short_answer(client, make_user):
    _, headers = make_user("asha")
    body = client.get("/health", headers=headers).json()
    assert body == {"status": "ok", "dynamodb": "connected"}


def test_an_administrator_of_another_tenant_gets_no_settings(client):
    stranger = bearer(forge(tenant_id="another-tenant"))
    body = client.get("/health", headers=stranger).json()
    assert body == {"status": "ok", "dynamodb": "connected"}
    assert_nothing_about_the_infrastructure(body)


def test_an_account_administrator_of_another_tenant_gets_no_settings(client, make_user):
    import time

    import jwt

    import user_service
    user_id, _ = make_user("zed")
    user_service.assign_role(user_id, "admin")
    token = jwt.encode({"sub": "zed", "role": "admin", "tenant_id": "another-tenant", "uid": user_id,
                        "jti": "j9", "iatms": int(time.time() * 1000), "exp": int(time.time()) + 600},
                       config.AUTH_SECRET, algorithm="HS256")
    assert_nothing_about_the_infrastructure(client.get("/health", headers=bearer(token)).json())


def test_the_administrator_of_the_default_tenant_still_gets_the_settings(client, admin_headers):
    body = client.get("/health", headers=admin_headers).json()
    assert body["dynamodb"] == "connected"
    assert body["config"]["dynamodb_table"] == config.DYNAMODB_TABLE
    assert body["config"]["menus_table"] == config.MENUS_TABLE
    assert body["config"]["s3_bucket"] == config.S3_BUCKET
    assert config.AUTH_SECRET not in str(body)


def test_a_database_failure_does_not_name_the_error_to_a_visitor(client, admin_headers, monkeypatch):
    class Boom(Exception):
        pass

    def broken(**_):
        raise Boom("table TestCustomers in account 123456789012 is not reachable")

    monkeypatch.setattr(database.get_dynamodb().client, "describe_table", broken, raising=False)
    visitor = client.get("/health").json()
    assert visitor == {"status": "ok", "dynamodb": "error"}
    assert "Boom" not in str(visitor) and "123456789012" not in str(visitor)
    assert client.get("/health", headers=admin_headers).json()["dynamodb"] == "error: Boom"
    assert "123456789012" not in client.get("/health", headers=admin_headers).text  # the message is never shown


def test_without_credentials_the_answer_is_short_for_a_visitor(client, monkeypatch):
    import main
    monkeypatch.setattr(main, "has_credentials", lambda: False)
    assert client.get("/health").json() == {"status": "ok", "dynamodb": "no-credentials"}
