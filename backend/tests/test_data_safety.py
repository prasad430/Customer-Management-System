"""Regression tests for data handling: audit issues 5, 8, 9, 10 and 12.

These use moto, so condition expressions, versioning and deletes behave like
the real DynamoDB and S3.
"""
import logging
from unittest import mock

import pytest
from botocore.exceptions import ClientError, EndpointConnectionError

import config
import customer_service
import database
import s3_service

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32
FORM = {"name": "Alice", "email": "alice@example.com", "mobile": "9876543210"}
OFFLINE = EndpointConnectionError(endpoint_url="https://dynamodb.example")
DENIED = ClientError({"Error": {"Code": "AccessDenied"}}, "DeleteObject")


def photos() -> list[str]:
    listing = database.get_s3().list_objects_v2(Bucket=config.S3_BUCKET)
    return [obj["Key"] for obj in listing.get("Contents", [])]


def stored(customer_id: str):
    return customer_service._table().get_item(Key={"id": customer_id}).get("Item")


def make(**extra):
    return customer_service.create_customer("Alice", "alice@example.com", "9876543210", **extra)


def with_photo():
    return make(image_data=PNG, content_type="image/png")


def failing_table(method: str, error: Exception, *, lands: bool = False):
    """A table whose ``method`` raises; with ``lands`` the write happens first."""
    real = customer_service._table()
    original = getattr(real, method)

    def fail(**kwargs):
        if lands:
            original(**kwargs)
        raise error

    setattr(real, method, fail)
    return mock.patch.object(customer_service, "_table", return_value=real)


# --- the normal life of a record ------------------------------------------

def test_create_update_delete_against_mock_aws(resources, authed_client):
    created = authed_client.post("/customers", data=FORM, files={"image": ("a.png", PNG, "image/png")})
    assert created.status_code == 201
    first_key = created.json()["image_key"]

    updated = authed_client.put(f"/customers/{created.json()['id']}", data={"name": "Alice B"},
                               files={"image": ("b.png", PNG + b"2", "image/png")})
    assert updated.status_code == 200
    assert updated.json()["name"] == "Alice B"
    assert photos() == [updated.json()["image_key"]] != [first_key]

    assert authed_client.delete(f"/customers/{created.json()['id']}").status_code == 204
    assert stored(created.json()["id"]) is None and photos() == []
    # versioning keeps the removed photos recoverable
    versions = database.get_s3().list_object_versions(Bucket=config.S3_BUCKET)
    assert {v["Key"] for v in versions["Versions"]} >= {first_key, updated.json()["image_key"]}


# --- 5: network failures ----------------------------------------------------

def test_network_error_on_create_returns_502_and_removes_the_new_photo(resources, authed_client):
    with failing_table("put_item", OFFLINE):
        r = authed_client.post("/customers", data=FORM, files={"image": ("a.png", PNG, "image/png")})
    assert r.status_code == 502
    assert "Could not reach AWS" in r.json()["detail"]
    assert photos() == []


def test_create_whose_reply_was_lost_is_reported_as_saved(resources):
    with failing_table("put_item", OFFLINE, lands=True):
        out = with_photo()
    assert stored(out.id)["image_key"] in photos()


def test_photo_is_kept_when_the_outcome_cannot_be_checked(resources):
    real = customer_service._table()
    real.put_item = mock.Mock(side_effect=OFFLINE)
    real.get_item = mock.Mock(side_effect=OFFLINE)
    with mock.patch.object(customer_service, "_table", return_value=real):
        with pytest.raises(customer_service.AWSError):
            with_photo()
    assert len(photos()) == 1


def test_network_error_on_update_keeps_the_old_photo(resources):
    before = with_photo()
    with failing_table("put_item", OFFLINE):
        with pytest.raises(customer_service.AWSError):
            customer_service.update_customer(before.id, image_data=PNG + b"2", content_type="image/png")
    assert photos() == [before.image_key]
    assert stored(before.id)["image_key"] == before.image_key


@pytest.mark.parametrize("method,call", [
    ("get_item", lambda cid: customer_service.get_customer(cid)),
    ("delete_item", lambda cid: customer_service.delete_customer(cid)),
    ("scan", lambda cid: customer_service.list_customers()),
])
def test_network_errors_become_app_errors(resources, method, call):
    customer = make()
    with failing_table(method, OFFLINE):
        with pytest.raises(customer_service.AWSError, match="Could not reach AWS"):
            call(customer.id)


# --- 8 and 10: photo cleanup failures --------------------------------------

def test_delete_succeeds_and_logs_when_s3_fails(resources, authed_client, caplog):
    customer = with_photo()
    with mock.patch.object(s3_service, "delete_image", side_effect=customer_service.AWSError("S3 down")):
        with caplog.at_level(logging.WARNING):
            r = authed_client.delete(f"/customers/{customer.id}")
    assert r.status_code == 204
    assert stored(customer.id) is None
    assert customer.image_key in caplog.text


def test_update_succeeds_and_logs_when_removing_the_old_photo_fails(resources, caplog):
    customer = with_photo()
    with mock.patch.object(s3_service, "delete_image", side_effect=customer_service.AWSError("S3 down")):
        with caplog.at_level(logging.WARNING):
            out = customer_service.update_customer(customer.id, image_data=PNG, content_type="image/png")
    assert out.image_key != customer.image_key
    assert customer.image_key in caplog.text


def test_access_denied_on_photo_delete_is_logged(resources, caplog):
    customer = with_photo()
    with mock.patch.object(database.get_s3(), "delete_object", side_effect=DENIED):
        with caplog.at_level(logging.WARNING):
            customer_service.delete_customer(customer.id)
    assert "access denied" in caplog.text.lower() and customer.image_key in caplog.text


# --- 9: concurrent edits and deletes ---------------------------------------

def test_edit_does_not_bring_back_a_customer_deleted_meanwhile(resources):
    customer = with_photo()
    real_upload = s3_service.upload_image

    def upload_then_delete(*args):
        real_upload(*args)
        customer_service._table().delete_item(Key={"id": customer.id})

    with mock.patch.object(s3_service, "upload_image", side_effect=upload_then_delete):
        with pytest.raises(customer_service.CustomerNotFoundError):
            customer_service.update_customer(customer.id, name="B", image_data=PNG, content_type="image/png")
    assert stored(customer.id) is None
    assert photos() == [customer.image_key]  # the unused new upload was removed


def test_concurrent_edit_of_another_field_is_not_lost(resources):
    customer = with_photo()
    real_upload = s3_service.upload_image

    def upload_while_someone_else_edits(*args):
        real_upload(*args)
        customer_service.update_customer(customer.id, mobile="1112223334")

    with mock.patch.object(s3_service, "upload_image", side_effect=upload_while_someone_else_edits):
        customer_service.update_customer(customer.id, name="B", image_data=PNG, content_type="image/png")
    item = stored(customer.id)
    assert (item["name"], item["mobile"]) == ("B", "1112223334")
    assert photos() == [item["image_key"]]


def test_extra_attributes_and_missing_fields_survive_an_edit(resources):
    customer_service._table().put_item(Item={"id": "legacy", "name": "Old", "notes": "keep me"})
    customer_service.update_customer("legacy", name="New")
    item = stored("legacy")
    assert (item["name"], item["notes"]) == ("New", "keep me")


def test_update_and_delete_of_unknown_id_are_404(resources, authed_client):
    assert authed_client.put("/customers/nope", data={"name": "X"}).status_code == 404
    assert authed_client.delete("/customers/nope").status_code == 404
    assert stored("nope") is None


# --- 12: client reuse ------------------------------------------------------

def test_one_s3_client_builds_every_photo_link(resources):
    for _ in range(20):
        with_photo()
    database.reset_clients()
    with mock.patch.object(database, "_new_session", wraps=database._new_session) as sessions:
        page, _ = customer_service.list_customers()
    assert len(page) == 20
    assert sessions.call_count == 1  # S3 and DynamoDB share it
