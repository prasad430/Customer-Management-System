"""A customer ID chosen by the user: stored as given, unique, and optional."""
from unittest import mock

import pytest
from botocore.exceptions import EndpointConnectionError

import config
import customer_service
import database

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32
FORM = {"name": "Alice", "email": "alice@example.com", "mobile": "9876543210"}


def add(client, customer_id=None, **extra):
    data = {**FORM, **extra, **({} if customer_id is None else {"id": customer_id})}
    return client.post("/customers", data=data)


def photos():
    listing = database.get_s3().list_objects_v2(Bucket=config.S3_BUCKET)
    return [obj["Key"] for obj in listing.get("Contents", [])]


def test_the_chosen_id_is_used_everywhere(resources, authed_client):
    created = add(authed_client, "  Cust_007-a  ")
    assert created.status_code == 201 and created.json()["id"] == "Cust_007-a"
    assert authed_client.get("/customers/Cust_007-a").json()["name"] == "Alice"
    assert authed_client.put("/customers/Cust_007-a", data={"name": "B"}).json()["id"] == "Cust_007-a"
    assert authed_client.delete("/customers/Cust_007-a").status_code == 204
    assert authed_client.get("/customers/Cust_007-a").status_code == 404


@pytest.mark.parametrize("blank", [None, "", "   "])
def test_without_an_id_one_is_generated(resources, authed_client, blank):
    created = add(authed_client, blank)
    assert created.status_code == 201
    assert len(created.json()["id"]) == 32


@pytest.mark.parametrize("bad", ["has space", "a/b", "..", "x?y", "é", "<b>", "a" * 65])
def test_unusable_ids_are_refused(resources, authed_client, bad):
    refused = add(authed_client, bad)
    assert refused.status_code == 422
    assert "ID may contain only" in refused.json()["detail"][0]["msg"]
    assert authed_client.get("/customers").json()["customers"] == []


def test_an_existing_id_is_never_overwritten(resources, authed_client):
    authed_client.post("/customers", data={**FORM, "id": "A1"}, files={"image": ("a.png", PNG, "image/png")})
    original = authed_client.get("/customers/A1").json()
    kept = photos()

    refused = authed_client.post("/customers", data={**FORM, "id": "A1", "name": "Mallory"},
                                files={"image": ("b.png", PNG + b"2", "image/png")})

    assert refused.status_code == 409 and "'A1' already exists" in refused.json()["detail"]
    assert authed_client.get("/customers/A1").json()["name"] == original["name"]
    assert photos() == kept  # the refused upload is not left behind


def test_the_same_details_twice_are_still_a_duplicate(resources, authed_client):
    assert add(authed_client, "A1").status_code == 201
    assert add(authed_client, "A1").status_code == 409


def test_an_id_taken_between_the_check_and_the_write_is_not_overwritten(resources):
    customer_service.create_customer("First", "a@b.co", "9876543210", customer_id="A1")
    with mock.patch.object(customer_service, "_exists", return_value=False):
        with pytest.raises(customer_service.CustomerConflictError):
            customer_service.create_customer("Second", "a@b.co", "9876543210", customer_id="A1",
                                             image_data=PNG, content_type="image/png")
    assert customer_service.get_customer("A1").name == "First"
    assert photos() == []


def test_a_write_retried_after_a_lost_reply_counts_as_saved(resources):
    """boto3 retries a write; the retry then finds our own record already there."""
    real = customer_service._table()
    original = real.put_item

    def put_twice(**kwargs):
        original(**kwargs)
        return original(**kwargs)

    real.put_item = put_twice
    with mock.patch.object(customer_service, "_table", return_value=real):
        out = customer_service.create_customer("A", "a@b.co", "9876543210", customer_id="A1",
                                               image_data=PNG, content_type="image/png")
    assert photos() == [out.image_key]


def test_a_reply_lost_for_good_is_checked_by_reading_back(resources):
    real = customer_service._table()
    original = real.put_item

    def lands_then_fails(**kwargs):
        original(**kwargs)
        raise EndpointConnectionError(endpoint_url="https://dynamodb.example")

    real.put_item = lands_then_fails
    with mock.patch.object(customer_service, "_table", return_value=real):
        out = customer_service.create_customer("A", "a@b.co", "9876543210", customer_id="A1")
    assert out.id == "A1"
