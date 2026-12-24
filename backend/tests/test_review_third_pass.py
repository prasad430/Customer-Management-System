"""Regression tests from the third review pass.

* An id in the address that could never exist is a 404 for menus, enquiries, users and roles too (not a
  502 from DynamoDB refusing an absurd key).
* A menu address holds only printable characters (no zero-width or right-to-left marks).
* After a DynamoDB server error (5xx) the customer write may have landed: the record is looked up, and
  its photo is never deleted while the record points at it.
* set_admin.py refuses a username with a backslash.
"""
import sys
from unittest import mock

import pytest
from botocore.exceptions import ClientError

import config
import customer_service
import database
import inquiry_service
import menu_service
import user_service
from test_data_safety import FORM as CUSTOMER, PNG, photos  # noqa: F401
from test_set_admin import env_file, run  # noqa: F401 - the fixture and helper of the set_admin tests

TOO_LONG = "x" * 3000


@pytest.fixture()
def client(local_client, resources):
    return local_client


# ------------------------------------------------------------------ ids in the address

@pytest.mark.parametrize("bad", [TOO_LONG, "a.b", "a b", "a%20b", "id;drop", "é"])
def test_a_menu_id_that_cannot_exist_is_404_and_never_reaches_the_data(client, admin_headers, bad):
    with mock.patch.object(menu_service, "get_menu") as get, mock.patch.object(menu_service, "update_menu") as upd, \
            mock.patch.object(menu_service, "delete_menu") as dele:
        assert client.get(f"/api/menus/{bad}").status_code == 404
        assert client.get(f"/api/menus/{bad}", headers=admin_headers).status_code == 404
        assert client.put(f"/api/menus/{bad}", headers=admin_headers, json={"menu_name": "x"}).status_code == 404
        assert client.delete(f"/api/menus/{bad}", headers=admin_headers).status_code == 404
    assert not (get.called or upd.called or dele.called)


@pytest.mark.parametrize("bad", [TOO_LONG, "a.b", "a b", "id;drop"])
def test_an_enquiry_id_that_cannot_exist_is_404_and_never_reaches_the_data(client, admin_headers, bad):
    with mock.patch.object(inquiry_service, "set_status") as put, mock.patch.object(inquiry_service, "delete_inquiry") as dele:
        assert client.put(f"/api/inquiries/{bad}", headers=admin_headers, json={"status": "handled"}).status_code == 404
        assert client.delete(f"/api/inquiries/{bad}", headers=admin_headers).status_code == 404
    assert not (put.called or dele.called)


@pytest.mark.parametrize("bad", [TOO_LONG, "a.b", "id;drop"])
def test_a_user_or_role_id_that_cannot_exist_is_404_and_never_reaches_the_data(client, admin_headers, bad):
    with mock.patch.object(user_service, "assign_role") as give, mock.patch.object(user_service, "remove_role") as take, \
            mock.patch.object(user_service, "set_status") as status:
        assert client.post(f"/api/users/{bad}/roles", headers=admin_headers, json={"role_id": "user"}).status_code == 404
        assert client.delete(f"/api/users/{bad}/roles/user", headers=admin_headers).status_code == 404
        assert client.delete(f"/api/users/abc/roles/{bad}", headers=admin_headers).status_code == 404
        assert client.put(f"/api/users/{bad}/status", headers=admin_headers, json={"status": "disabled"}).status_code == 404
    assert not (give.called or take.called or status.called)


def test_the_answer_does_not_repeat_the_absurd_id(client, admin_headers):
    r = client.get(f"/api/menus/{TOO_LONG}", headers=admin_headers)
    assert r.status_code == 404 and TOO_LONG not in r.text and len(r.text) < 200


def test_real_ids_still_work_and_unknown_real_looking_ids_are_still_404(client, admin_headers, make_user):
    made = client.post("/api/menus", headers=admin_headers, json={"menu_name": "A", "menu_url": "/a"}).json()
    assert client.get(f"/api/menus/{made['menu_id']}", headers=admin_headers).status_code == 200
    assert client.put(f"/api/menus/{made['menu_id']}", headers=admin_headers, json={"menu_name": "B"}).status_code == 200
    assert client.get("/api/menus/" + "0" * 32, headers=admin_headers).status_code == 404
    user_id, _ = make_user("asha")
    assert client.post(f"/api/users/{user_id}/roles", headers=admin_headers, json={"role_id": "admin"}).status_code == 201
    assert client.delete(f"/api/users/{user_id}/roles/admin", headers=admin_headers).status_code == 204
    assert client.put(f"/api/users/{user_id}/status", headers=admin_headers, json={"status": "disabled"}).status_code == 200
    assert client.delete(f"/api/menus/{made['menu_id']}", headers=admin_headers).status_code == 204


# ------------------------------------------------------------------ menu addresses

HIDDEN = ["/abc\u200bdef", "/ab\u202ecd", "https://example.com/\u200b", "/a\u0007b", "/a\u00a0b", "/a\u2028b", "/a\ufeffb"]


@pytest.mark.parametrize("url", HIDDEN)
def test_a_menu_address_with_a_hidden_character_is_refused_on_create_and_update(client, admin_headers, url):
    assert client.post("/api/menus", headers=admin_headers, json={"menu_name": "X", "menu_url": url}).status_code == 422
    made = client.post("/api/menus", headers=admin_headers, json={"menu_name": "Y", "menu_url": "/y"}).json()
    r = client.put(f"/api/menus/{made['menu_id']}", headers=admin_headers, json={"menu_url": url})
    assert r.status_code == 422
    assert client.get(f"/api/menus/{made['menu_id']}", headers=admin_headers).json()["menu_url"] == "/y"


@pytest.mark.parametrize("url", ["/about-us", "/caf\u00e9", "/a/b?c=1#d", "https://example.com/a?b=1"])
def test_ordinary_menu_addresses_are_still_accepted(client, admin_headers, url):
    assert client.post("/api/menus", headers=admin_headers, json={"menu_name": "Ok", "menu_url": url}).status_code == 201


# ------------------------------------------------------------------ a 5xx may have applied the write

def server_error(code="InternalServerError", status=500):
    return ClientError({"Error": {"Code": code}, "ResponseMetadata": {"HTTPStatusCode": status}}, "PutItem")


def test_a_refusal_with_a_client_status_is_not_saved_and_does_not_look_again():
    item = {"id": "A1"}
    with mock.patch.object(customer_service, "_table") as table:
        refusal = ClientError({"Error": {"Code": "ValidationException"}, "ResponseMetadata": {"HTTPStatusCode": 400}}, "PutItem")
        assert customer_service._write_outcome(item, refusal) == "not_saved"
    assert not table.called


def test_an_error_without_a_status_is_still_a_refusal():
    with mock.patch.object(customer_service, "_table") as table:
        assert customer_service._write_outcome({"id": "A1"}, ClientError({"Error": {"Code": "X"}}, "PutItem")) == "not_saved"
    assert not table.called


@pytest.mark.parametrize("status", [500, 503])
def test_after_a_server_error_the_record_is_looked_up(resources, status):
    item = {"id": "A1", "name": "Alice"}
    customer_service._table().put_item(Item=item)
    assert customer_service._write_outcome(item, server_error(status=status)) == "saved"
    assert customer_service._write_outcome({**item, "name": "Other"}, server_error(status=status)) == "not_saved"


def test_a_created_customer_keeps_its_photo_when_the_write_landed_but_the_answer_was_a_server_error(resources):
    real = database.Table.put_item

    def lands_then_fails(self, Item, ConditionExpression=None):
        real(self, Item=Item, ConditionExpression=ConditionExpression)
        raise server_error("ServiceUnavailable", 503)

    with mock.patch.object(database.Table, "put_item", lands_then_fails):
        made = customer_service.create_customer("Alice", "alice@example.com", "9876543210",
                                                image_data=PNG, content_type="image/png")
    assert made.image_key in photos()  # the record points at it, so it must still be there
    assert customer_service.get_customer(made.id).image_key == made.image_key


def test_a_created_customer_that_really_failed_on_a_server_error_loses_its_orphan_photo(resources):
    def fails(self, Item, ConditionExpression=None):
        raise server_error("InternalServerError", 500)

    with mock.patch.object(database.Table, "put_item", fails):
        with pytest.raises(database.AWSError):
            customer_service.create_customer("Alice", "alice@example.com", "9876543210",
                                             image_data=PNG, content_type="image/png")
    assert photos() == []  # nothing was stored, so the uploaded photo is cleaned up


# ------------------------------------------------------------------ set_admin username

@pytest.mark.parametrize("name", ["a\\b", "back\\", "x'y"])
def test_set_admin_refuses_a_username_dotenv_could_misread(env_file, monkeypatch, name):
    before = env_file.read_bytes()
    with pytest.raises(SystemExit) as stop:
        run(monkeypatch, "--username", name, "--password-stdin", password="a-long-enough-pass")
    assert "quotes, backslashes or control characters" in str(stop.value)
    assert env_file.read_bytes() == before  # nothing was written
