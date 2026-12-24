"""Unit tests: customer_service + main.py validation, with AWS mocked out.

Run:  cd backend && python -m pytest tests/ -v
No AWS account or credentials needed — S3 and DynamoDB are faked in-memory.
"""
from unittest import mock

import pytest
from botocore.exceptions import ClientError

import customer_service
import s3_service


# ---------------------------------------------------------------- fakes


class FakeTable:
    """In-memory stand-in for a DynamoDB Table resource."""

    def __init__(self):
        self.items: dict = {}
        self.fail_next_write = False

    def put_item(self, Item, ConditionExpression=None):
        if self.fail_next_write:
            self.fail_next_write = False
            raise ClientError(
                {"Error": {"Code": "ValidationException", "Message": "boom"}},
                "PutItem",
            )
        self.items[Item["id"]] = dict(Item)
        return {}

    def get_item(self, Key, ConsistentRead=False):
        item = self.items.get(Key["id"])
        # Return a copy, matching DynamoDB semantics (in-place mutation of the
        # returned dict must NOT leak into the table).
        return {"Item": dict(item) if item is not None else None}

    def delete_item(self, Key, ConditionExpression=None, ReturnValues=None):
        item = self.items.pop(Key["id"], None)
        if item is None and ConditionExpression is not None:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "DeleteItem")
        return {"Attributes": item} if item else {}

    def scan(self, **kwargs):
        return {"Items": [dict(v) for v in self.items.values()]}


@pytest.fixture()
def fake_table():
    t = FakeTable()
    with mock.patch("customer_service.get_dynamodb") as gd:
        gd.return_value.Table.return_value = t
        yield t


@pytest.fixture(autouse=True)
def fake_s3():
    """Patch all S3 side effects with in-memory records."""
    store: dict = {}

    def _upload(key, data, content_type):
        store[key] = (data, content_type)
        return key

    def _presign(key):
        return f"https://s3.example/{key}?sig=test"

    with mock.patch.object(s3_service, "new_image_key", return_value="customers/test.jpg") as nk, \
         mock.patch.object(s3_service, "upload_image", side_effect=_upload), \
         mock.patch.object(s3_service, "get_presigned_url", side_effect=_presign), \
         mock.patch.object(s3_service, "delete_image") as di:
        yield {"store": store, "deleted": di}


# ---------------------------------------------------------------- create


def test_create_customer_stores_record(fake_table, fake_s3):
    out = customer_service.create_customer(
        "Durga", "durga@example.com", "+919812345678",
        image_data=b"imgbytes", content_type="image/jpeg",
    )
    assert out.image_key == "customers/test.jpg"
    assert out.image_url == "https://s3.example/customers/test.jpg?sig=test"
    assert fake_table.items[out.id] == {
        "id": out.id,
        "name": "Durga",
        "email": "durga@example.com",
        "mobile": "+919812345678",
        "image_key": "customers/test.jpg",
    }
    assert fake_s3["store"]["customers/test.jpg"] == (b"imgbytes", "image/jpeg")


def test_create_customer_without_image(fake_table, fake_s3):
    out = customer_service.create_customer("A", "a@b.co", "12345678")
    assert out.image_key is None and out.image_url is None
    assert fake_table.items[out.id]["image_key"] == ""


def test_create_rolls_back_image_on_db_failure(fake_table, fake_s3):
    fake_table.fail_next_write = True
    with mock.patch.object(customer_service.s3_service, "delete_image") as di:
        with pytest.raises(customer_service.AWSError):
            customer_service.create_customer(
                "A", "a@b.co", "12345678",
                image_data=b"x", content_type="image/png",
            )
        di.assert_called_once_with("customers/test.jpg")


# ---------------------------------------------------------------- read


def test_get_customer_not_found(fake_table, fake_s3):
    with pytest.raises(customer_service.CustomerNotFoundError):
        customer_service.get_customer("missing")


def test_list_customers(fake_table, fake_s3):
    customer_service.create_customer("A", "a@b.co", "111")
    customer_service.create_customer("B", "b@b.co", "222")
    page, next_key = customer_service.list_customers()
    assert len(page) == 2
    assert next_key is None  # FakeTable.scan has no LastEvaluatedKey


def test_list_customers_pages_via_exclusive_start(fake_table, fake_s3):
    """ExclusiveStartKey is forwarded to scan; next key is returned when set."""
    customer_service.create_customer("A", "a@b.co", "111")

    def _scan(**kwargs):
        fake_table.last_scan_kwargs = kwargs
        out = {"Items": list(fake_table.items.values())}
        if "ExclusiveStartKey" in kwargs:
            out["LastEvaluatedKey"] = {"id": "sentinel"}
        return out

    with mock.patch.object(fake_table, "scan", side_effect=_scan):
        _, next_key = customer_service.list_customers(limit=1, exclusive_start={"id": "sentinel"})
    assert next_key == {"id": "sentinel"}
    assert fake_table.last_scan_kwargs["Limit"] == 1
    assert fake_table.last_scan_kwargs["ExclusiveStartKey"] == {"id": "sentinel"}


def test_create_rollback_failure_does_not_mask_db_error(fake_table, fake_s3):
    """If S3 cleanup fails, the original DynamoDB error must still surface."""
    fake_table.fail_next_write = True
    with mock.patch.object(
        customer_service.s3_service, "delete_image",
        side_effect=customer_service.AWSError("s3 cleanup also failed"),
    ) as di:
        with pytest.raises(customer_service.AWSError, match="DynamoDB"):
            customer_service.create_customer(
                "A", "a@b.co", "111", image_data=b"x", content_type="image/jpeg"
            )
        di.assert_called_once_with("customers/test.jpg")


# ---------------------------------------------------------------- update


def test_update_text_fields(fake_table, fake_s3):
    c = customer_service.create_customer("A", "a@b.co", "111")
    out = customer_service.update_customer(c.id, name="A2", mobile="999")
    assert out.name == "A2" and out.mobile == "999"
    assert out.email == "a@b.co"


def test_update_replaces_image_and_deletes_old(fake_table, fake_s3):
    c = customer_service.create_customer("A", "a@b.co", "111", image_data=b"x", content_type="image/jpeg")
    assert c.image_key == "customers/test.jpg"
    # Use a different key for the replacement so old-key cleanup is exercised.
    with mock.patch.object(customer_service.s3_service, "new_image_key",
                           return_value="customers/new.png"), \
         mock.patch.object(customer_service.s3_service, "delete_image") as di:
        out = customer_service.update_customer(c.id, image_data=b"new", content_type="image/png")
        assert out.image_key == "customers/new.png"
        di.assert_called_once_with("customers/test.jpg")  # old object cleaned up


def test_update_missing_id(fake_table, fake_s3):
    with pytest.raises(customer_service.CustomerNotFoundError):
        customer_service.update_customer("nope", name="X")


def test_update_db_failure_raises_app_error_and_rolls_back_new_image(
    fake_table, fake_s3
):
    """HIGH #2: a DynamoDB failure during update must surface as AWSError
    (so the API returns a clean 502), and the newly uploaded image is removed."""
    c = customer_service.create_customer("A", "a@b.co", "111")
    fake_table.fail_next_write = True
    with mock.patch.object(customer_service.s3_service, "new_image_key",
                           return_value="customers/new.png"), \
         mock.patch.object(customer_service.s3_service, "delete_image") as di:
        with pytest.raises(customer_service.AWSError, match="DynamoDB"):
            customer_service.update_customer(
                c.id, image_data=b"new", content_type="image/png"
            )
        # Rolled back the new key; the customer's old key was untouched.
        di.assert_called_once_with("customers/new.png")
        again = customer_service.get_customer(c.id)
        assert again.image_key == c.image_key  # old image preserved


# ---------------------------------------------------------------- delete


def test_delete_removes_record_and_image(fake_table, fake_s3):
    c = customer_service.create_customer("A", "a@b.co", "111", image_data=b"x", content_type="image/jpeg")
    with mock.patch.object(customer_service.s3_service, "delete_image") as di:
        customer_service.delete_customer(c.id)
        di.assert_called_once_with(c.image_key)
    with pytest.raises(customer_service.CustomerNotFoundError):
        customer_service.get_customer(c.id)
