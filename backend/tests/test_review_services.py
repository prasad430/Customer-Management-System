"""Regression tests for the code-review fixes in the services and models.

customer_service (lost-reply photo clean-up), models (email limit, unused field), inquiry_service
(bounded list, single-step status change) and s3_service (delete). All on moto.
"""
import logging
from unittest import mock

import pytest
from botocore.exceptions import ClientError
from pydantic import ValidationError

import config
import customer_service
import database
import inquiry_service
import models
import s3_service
from models import InquiryCreate

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32
# 244 characters: a valid address (labels within the 63-character limit) that is over the 200 limit
LONG_EMAIL = "a" * 60 + "@" + ".".join(["b" * 60] * 3) + ".com"


def photos() -> list[str]:
    listing = database.get_s3().list_objects_v2(Bucket=config.S3_BUCKET)
    return [obj["Key"] for obj in listing.get("Contents", [])]


# ------------------------------------------------------------------ customer_service: lost reply on update

def test_a_lost_reply_on_a_photo_change_still_removes_the_old_photo(resources):
    """boto retries a write whose reply was lost; the retry then finds our own new record."""
    customer = customer_service.create_customer("A", "a@example.com", "9876543210",
                                                image_data=PNG, content_type="image/png")
    real = customer_service._table()
    original_put = real.put_item
    calls = []

    def put_that_lands_but_reports_a_failed_condition(**kwargs):
        calls.append(1)
        if len(calls) == 1:
            original_put(**kwargs)  # the write lands ...
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")  # ... the retry is refused
        return original_put(**kwargs)

    real.put_item = put_that_lands_but_reports_a_failed_condition
    with mock.patch.object(customer_service, "_table", return_value=real):
        out = customer_service.update_customer(customer.id, image_data=PNG + b"2", content_type="image/png")
    assert len(calls) == 2
    assert out.image_key != customer.image_key
    assert photos() == [out.image_key]  # the replaced photo is gone, not orphaned for ever


def test_a_concurrent_photo_change_removes_both_replaced_photos(resources):
    customer = customer_service.create_customer("A", "a@example.com", "9876543210",
                                                image_data=PNG, content_type="image/png")
    real_upload = s3_service.upload_image
    state = {}

    def upload_while_someone_else_changes_the_photo(key, data, content_type):
        real_upload(key, data, content_type)
        if "theirs" in state:  # only the first upload is interrupted
            return
        state["theirs"] = None
        state["theirs"] = customer_service.update_customer(
            customer.id, image_data=PNG + b"3", content_type="image/png").image_key

    with mock.patch.object(s3_service, "upload_image", side_effect=upload_while_someone_else_changes_the_photo):
        out = customer_service.update_customer(customer.id, image_data=PNG + b"4", content_type="image/png")
    assert photos() == [out.image_key]  # neither the original nor the other editor's photo is left over
    assert state["theirs"] != out.image_key


def test_a_text_only_edit_never_removes_the_photo(resources):
    customer = customer_service.create_customer("A", "a@example.com", "9876543210",
                                                image_data=PNG, content_type="image/png")
    customer_service.update_customer(customer.id, name="B")
    assert photos() == [customer.image_key]


def test_the_customer_module_says_it_is_single_tenant():
    doc = customer_service.__doc__.lower()
    assert "single tenant" in doc and "migrat" in doc


# ------------------------------------------------------------------ models

def test_updating_with_a_too_long_email_is_refused_like_creating():
    with pytest.raises(ValidationError, match="Email is too long"):
        models.CustomerUpdate(email=LONG_EMAIL)
    with pytest.raises(ValidationError, match="Email is too long"):
        models.CustomerCreate(name="A", email=LONG_EMAIL, mobile="9876543210")
    assert models.CustomerUpdate(email="ok@example.com").email == "ok@example.com"
    assert models.CustomerUpdate().email is None


def test_the_update_route_refuses_a_too_long_email(resources, authed_client):
    # 422 comes from validation, before the (unknown) id would be looked up
    r = authed_client.put("/customers/unknown-id", data={"email": LONG_EMAIL})
    assert r.status_code == 422


def test_the_unused_image_key_input_is_gone_from_the_request_models():
    assert "image_key" not in models.CustomerBase.model_fields
    assert "image_key" not in models.CustomerUpdate.model_fields
    assert "image_key" not in models.CustomerCreate.model_fields
    assert "image_key" in models.CustomerOut.model_fields  # the response shape is unchanged


# ------------------------------------------------------------------ inquiry_service

BOOKING = InquiryCreate(kind="quote", name="Ravi", email="ravi@example.com", phone="9990364345",
                        service="car", destination="Dehradun", message="Airport pickup for six people")


def make_inquiries(count: int) -> list[str]:
    return [inquiry_service.create_inquiry("t1", BOOKING) for _ in range(count)]


def test_the_list_is_capped_to_the_newest_enquiries(resources, monkeypatch):
    monkeypatch.setattr(inquiry_service, "MAX_LISTED_INQUIRIES", 3)
    ids = make_inquiries(5)
    listed = inquiry_service.list_inquiries("t1")
    assert len(listed) == 3
    assert [i.inquiry_id for i in listed] == [i.inquiry_id for i in sorted(
        inquiry_service.list_inquiries("t1"), key=lambda i: (i.created_at, i.inquiry_id), reverse=True)]
    assert set(i.inquiry_id for i in listed) <= set(ids)


def test_the_cap_keeps_the_newest_and_applies_after_the_status_filter(resources, monkeypatch):
    ids = make_inquiries(4)
    table = inquiry_service._table()
    for n, inquiry_id in enumerate(ids):  # force a known order: ids[0] oldest ... ids[3] newest
        table.update_item(Key={"tenant_id": "t1", "inquiry_id": inquiry_id},
                          UpdateExpression="SET created_at = :c",
                          ExpressionAttributeValues={":c": f"2030-01-0{n + 1}T00:00:00.000+00:00"})
    inquiry_service.set_status("t1", ids[3], "handled")
    inquiry_service.set_status("t1", ids[2], "handled")
    monkeypatch.setattr(inquiry_service, "MAX_LISTED_INQUIRIES", 2)
    assert [i.inquiry_id for i in inquiry_service.list_inquiries("t1")] == [ids[3], ids[2]]
    assert [i.inquiry_id for i in inquiry_service.list_inquiries("t1", status="new")] == [ids[1], ids[0]]
    monkeypatch.setattr(inquiry_service, "MAX_LISTED_INQUIRIES", 1)
    assert [i.inquiry_id for i in inquiry_service.list_inquiries("t1", status="new")] == [ids[1]]


def test_the_default_cap_is_generous():
    assert inquiry_service.MAX_LISTED_INQUIRIES == 1000


def test_set_status_never_rewrites_the_whole_item(resources):
    (inquiry_id,) = make_inquiries(1)
    with mock.patch.object(database.Table, "put_item", side_effect=AssertionError("whole-item write")):
        out = inquiry_service.set_status("t1", inquiry_id, "handled")
    assert out.status == "handled" and out.name == "Ravi" and out.updated_at >= out.created_at


def test_a_change_made_at_the_same_moment_is_not_lost(resources):
    (inquiry_id,) = make_inquiries(1)
    key = {"tenant_id": "t1", "inquiry_id": inquiry_id}
    real_get = database.Table.get_item

    def get_then_another_writer_adds_a_note(self, Key, ConsistentRead=False):
        found = real_get(self, Key, ConsistentRead)
        self.update_item(Key=Key, UpdateExpression="SET internal_note = :n", ExpressionAttributeValues={":n": "call back"})
        return found

    with mock.patch.object(database.Table, "get_item", get_then_another_writer_adds_a_note):
        inquiry_service.set_status("t1", inquiry_id, "handled")
    stored = inquiry_service._table().get_item(Key=key, ConsistentRead=True)["Item"]
    assert stored["status"] == "handled" and stored["internal_note"] == "call back"


def test_set_status_does_not_create_a_missing_enquiry(resources):
    with pytest.raises(inquiry_service.InquiryNotFoundError):
        inquiry_service.set_status("t1", "nope", "handled")
    assert inquiry_service._table().get_item(Key={"tenant_id": "t1", "inquiry_id": "nope"}).get("Item") is None


def test_set_status_is_scoped_to_the_tenant(resources):
    (inquiry_id,) = make_inquiries(1)
    with pytest.raises(inquiry_service.InquiryNotFoundError):
        inquiry_service.set_status("other-tenant", inquiry_id, "handled")
    assert inquiry_service.list_inquiries("t1")[0].status == "new"
    assert inquiry_service.list_inquiries("other-tenant") == []


def test_set_status_reports_a_missing_table_as_an_app_error(local_client):
    with pytest.raises(inquiry_service.AWSError):  # no `resources`: the table does not exist
        inquiry_service.set_status("t1", "x", "handled")


# ------------------------------------------------------------------ s3_service.delete_image

def test_deleting_a_photo_that_is_not_there_is_not_an_error(resources):
    s3_service.delete_image("customers/never-existed.png")  # S3 answers 204


def test_any_s3_error_on_delete_becomes_an_app_error(resources):
    for code in ("AccessDenied", "NoSuchKey", "InternalError"):
        error = ClientError({"Error": {"Code": code}}, "DeleteObject")
        with mock.patch.object(database.get_s3(), "delete_object", side_effect=error):
            with pytest.raises(s3_service.AWSError):
                s3_service.delete_image("customers/x.png")


def test_the_delete_helper_has_no_dead_no_such_key_branch():
    import inspect
    assert "NoSuchKey" not in inspect.getsource(s3_service.delete_image).split('"""')[2]


def test_a_failed_photo_delete_is_still_logged_not_raised(resources, caplog):
    customer = customer_service.create_customer("A", "a@example.com", "9876543210",
                                                image_data=PNG, content_type="image/png")
    error = ClientError({"Error": {"Code": "AccessDenied"}}, "DeleteObject")
    with mock.patch.object(database.get_s3(), "delete_object", side_effect=error):
        with caplog.at_level(logging.WARNING):
            customer_service.delete_customer(customer.id)
    assert customer.image_key in caplog.text
