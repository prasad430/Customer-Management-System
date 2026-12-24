"""API-level tests for main.py validation rules (no AWS needed)."""
import base64
import io
import json
from unittest import mock

import pytest

import config
import customer_service

# A minimal 1x1 red PNG.
TINY_PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de"
    "0000000d4944415478da63fc63606060f80f00654a7d2d010000000049454e44ae426082"
)


@pytest.fixture()
def client(authed_client):
    return authed_client


def _post(client, **fields):
    return client.post("/customers", data=fields)


def _post_with_image(client, content_type: str, data: bytes, filename="p.png"):
    form = {"name": "A", "email": "a@b.co", "mobile": "12345678"}
    files = {"image": (filename, io.BytesIO(data), content_type)}
    return client.post("/customers", data=form, files=files)


# ------------------------------------------------------------- validation


def test_create_rejects_bad_email(client):
    r = _post(client, name="A", email="not-an-email", mobile="12345678")
    assert r.status_code == 422


def test_create_rejects_short_mobile(client):
    r = _post(client, name="A", email="a@b.co", mobile="123")
    assert r.status_code == 422


def test_create_rejects_bad_image_type(client):
    r = _post_with_image(client, "text/plain", b"hi", "evil.txt")
    assert r.status_code == 415


def test_create_rejects_oversized_image(client, monkeypatch):
    monkeypatch.setattr(config, "MAX_IMAGE_SIZE_BYTES", 10)
    # Start with PNG magic bytes so the size check fires before magic-byte check.
    r = _post_with_image(client, "image/png", TINY_PNG + b"x" * 100, "big.png")
    assert r.status_code == 413


def test_create_rejects_spoofed_content_type(client):
    """MEDIUM #4: a file with Content-Type: image/png but text bytes must 415."""
    r = _post_with_image(client, "image/png", b"this is not a png file", "fake.png")
    assert r.status_code == 415
    assert "File contents do not match" in r.text


def test_create_accepts_valid_image_magic(client):
    """Genuine PNG magic bytes pass the magic-byte validator."""
    fake = customer_service.CustomerOut(
        id="abc", name="A", email="a@b.co", mobile="12345678",
        image_key="customers/k.png", image_url=None,
    )
    with mock.patch.object(customer_service, "create_customer", return_value=fake):
        r = _post_with_image(client, "image/png", TINY_PNG, "real.png")
        assert r.status_code == 201


def test_create_success_calls_service(client):
    fake = customer_service.CustomerOut(
        id="abc", name="A", email="a@b.co", mobile="12345678",
        image_key=None, image_url=None,
    )
    with mock.patch.object(
        customer_service, "create_customer", return_value=fake
    ) as cc:
        r = _post(client, name="A", email="a@b.co", mobile="12345678")
        assert r.status_code == 201
        assert r.json()["id"] == "abc"
        cc.assert_called_once()


def test_get_missing_customer_is_404(client):
    with mock.patch.object(
        customer_service, "get_customer",
        side_effect=customer_service.CustomerNotFoundError("Customer 'x' not found."),
    ):
        r = client.get("/customers/x")
        assert r.status_code == 404


def test_update_rejects_bad_mobile(client):
    r = client.put("/customers/1", data={"mobile": "12"})
    assert r.status_code == 422


def test_delete_missing_customer_is_404(client):
    with mock.patch.object(
        customer_service, "delete_customer",
        side_effect=customer_service.CustomerNotFoundError("Customer 'x' not found."),
    ):
        r = client.delete("/customers/x")
        assert r.status_code == 404


def test_aws_error_maps_to_502(client):
    with mock.patch.object(
        customer_service, "list_customers",
        side_effect=customer_service.AWSError("dynamodb down"),
    ):
        r = client.get("/customers")
        assert r.status_code == 502


def test_list_returns_paginated_shape(client):
    """MEDIUM #3: list endpoint returns {customers: [...], next_token: str|None}."""
    fake = [
        customer_service.CustomerOut(
            id="1", name="A", email="a@b.co", mobile="12345678",
            image_key=None, image_url=None,
        )
    ]
    with mock.patch.object(
        customer_service, "list_customers",
        return_value=(fake, {"id": "2"}),
    ):
        r = client.get("/customers?limit=10")
        assert r.status_code == 200
        body = r.json()
        assert "customers" in body and len(body["customers"]) == 1
        assert "next_token" in body and body["next_token"] is not None
        # Token is urlsafe-base64-encoded JSON of the ExclusiveStartKey.
        decoded = json.loads(base64.urlsafe_b64decode(body["next_token"].encode()))
        assert decoded == {"id": "2"}


def test_list_rejects_bad_next_token(client):
    r = client.get("/customers?next_token=not-base64-json!!!")
    assert r.status_code == 400
