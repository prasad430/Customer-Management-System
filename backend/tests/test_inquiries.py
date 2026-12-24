"""Booking and quote enquiries from the website, and the administrator's view of them."""
from datetime import date, timedelta

import pytest

import config
import database
import main
from test_auth import bearer, forge

TODAY = date.today()
SOON = (TODAY + timedelta(days=10)).isoformat()
LATER = (TODAY + timedelta(days=13)).isoformat()

BOOKING = {"kind": "booking", "name": "Asha Rao", "email": "Asha@Example.com", "phone": "+91 99903 64345",
           "destination": "Shimla", "check_in": SOON, "check_out": LATER, "guests": 4, "message": "Sea facing, please"}
QUOTE = {"kind": "quote", "name": "Ravi", "email": "ravi@example.com", "phone": "9990364345",
         "service": "car", "destination": "Dehradun", "message": "Airport pickup for six people"}


@pytest.fixture(autouse=True)
def fresh_limit():
    main._enquiry_limit.reset()
    yield
    main._enquiry_limit.reset()


@pytest.fixture()
def client(local_client, resources):
    return local_client


def send(client, **body):
    return client.post("/api/inquiries", json=body)


# ------------------------------------------------------------------ sending

def test_a_visitor_can_send_a_booking_without_signing_in(client):
    r = send(client, **BOOKING)
    assert r.status_code == 201
    body = r.json()
    assert len(body["reference"]) == 8 and "Thank you" in body["message"]
    assert "Asha" not in r.text and "@" not in r.text  # nothing personal is echoed back


def test_a_visitor_can_send_a_quote_request(client):
    assert send(client, **QUOTE).status_code == 201


def test_the_enquiry_is_stored_in_dynamodb_for_the_default_tenant(client, admin_headers):
    send(client, **BOOKING)
    raw = database.get_dynamodb().Table(config.INQUIRIES_TABLE).query(
        __import__("boto3.dynamodb.conditions", fromlist=["Key"]).Key("tenant_id").eq(config.DEFAULT_TENANT_ID))["Items"]
    assert len(raw) == 1
    item = raw[0]
    assert item["kind"] == "booking" and item["service"] == "stay" and item["status"] == "new"
    assert item["email"] == "asha@example.com" and item["destination"] == "Shimla"
    assert item["check_in"] == SOON and int(item["guests"]) == 4
    assert item["tenant_id"] == config.DEFAULT_TENANT_ID and item["created_at"] == item["updated_at"]
    assert database.get_dynamodb().Table(config.DYNAMODB_TABLE).scan(Limit=5)["Items"] == []  # never customers


def test_empty_optional_fields_are_simply_not_stored(client, admin_headers):
    send(client, **{**QUOTE, "destination": "  ", "guests": None})
    stored = client.get("/api/inquiries", headers=admin_headers).json()[0]
    assert stored["destination"] is None and stored["guests"] is None and stored["check_in"] is None


@pytest.mark.parametrize("change", [
    {"name": ""}, {"name": "x" * 101}, {"email": "nope"}, {"phone": "abc"}, {"phone": "123"},
    {"kind": "complaint"}, {"guests": 0}, {"guests": 51}, {"guests": "many"},
    {"message": "x" * 1001}, {"destination": "d" * 101}, {"name": "bad\x00name"},
    {"destination": None}, {"check_in": None}, {"check_out": None},
    {"check_in": (TODAY - timedelta(days=5)).isoformat()},
    {"check_out": SOON}, {"check_out": (TODAY + timedelta(days=1)).isoformat()},
    {"check_in": "31 Dec"}, {"role": "admin"}, {"status": "handled"}, {"tenant_id": "other"},
])
def test_an_invalid_booking_is_refused_and_not_stored(client, admin_headers, change):
    assert send(client, **{**BOOKING, **change}).status_code == 422
    assert client.get("/api/inquiries", headers=admin_headers).json() == []


@pytest.mark.parametrize("change", [
    {"service": None}, {"service": "yacht"}, {"message": None}, {"message": "hi"},
    {"check_in": SOON, "check_out": (TODAY + timedelta(days=1)).isoformat()},
])
def test_an_invalid_quote_is_refused(client, change):
    assert send(client, **{**QUOTE, **change}).status_code == 422


def _in(days):
    return (TODAY + timedelta(days=days)).isoformat()


@pytest.mark.parametrize("change", [
    {"check_in": "9999-12-30", "check_out": "9999-12-31"},               # absurdly far away
    {"check_in": _in(731), "check_out": _in(733)},                        # just past two years
    {"check_in": _in(10), "check_out": _in(10 + 366)},                    # a stay longer than a year
    {"check_in": _in(10), "check_out": _in(731)},                         # ends past two years
])
def test_a_booking_must_be_within_two_years_and_at_most_a_year_long(client, admin_headers, change):
    assert send(client, **{**BOOKING, **change}).status_code == 422
    assert client.get("/api/inquiries", headers=admin_headers).json() == []


def test_the_limits_apply_to_quote_dates_too(client):
    assert send(client, **{**QUOTE, "check_in": "9999-01-01", "check_out": "9999-01-05"}).status_code == 422
    assert send(client, **{**QUOTE, "check_in": _in(10), "check_out": _in(400)}).status_code == 422


def test_the_edges_of_the_limits_are_accepted(client):
    assert send(client, **{**BOOKING, "check_in": _in(729), "check_out": _in(730)}).status_code == 201
    assert send(client, **{**BOOKING, "check_in": _in(10), "check_out": _in(375)}).status_code == 201  # 365 nights


def test_a_quote_may_have_no_dates_and_a_booking_may_start_today(client):
    assert send(client, **QUOTE).status_code == 201
    assert send(client, **{**BOOKING, "check_in": TODAY.isoformat()}).status_code == 201


def test_the_hidden_field_catches_form_filling_programs(client, admin_headers):
    r = send(client, **{**BOOKING, "website": "http://spam.example"})
    assert r.status_code == 201 and r.json()["reference"] == "00000000"
    assert client.get("/api/inquiries", headers=admin_headers).json() == []


def test_too_many_enquiries_are_slowed_down(client):
    for _ in range(20):
        assert send(client, **QUOTE).status_code == 201
    r = send(client, **QUOTE)
    assert r.status_code == 429 and r.headers["retry-after"]


def test_a_missing_table_is_a_clear_502(local_client):
    assert send(local_client, **QUOTE).status_code == 502  # no `resources`: the table does not exist


def test_malformed_json_is_422(client):
    assert client.post("/api/inquiries", content=b"{x", headers={"Content-Type": "application/json"}).status_code == 422


# ------------------------------------------------------------------ the administrator's view

def test_only_administrators_can_read_or_change_enquiries(client, admin_headers):
    send(client, **BOOKING)
    iid = client.get("/api/inquiries", headers=admin_headers).json()[0]["inquiry_id"]
    anonymous = [client.get("/api/inquiries"), client.put(f"/api/inquiries/{iid}", json={"status": "handled"}),
                 client.delete(f"/api/inquiries/{iid}")]
    assert [a.status_code for a in anonymous] == [401, 401, 401]
    viewer = bearer(forge(role="viewer"))
    assert client.get("/api/inquiries", headers=viewer).status_code == 403
    assert client.delete(f"/api/inquiries/{iid}", headers=viewer).status_code == 403
    assert len(client.get("/api/inquiries", headers=admin_headers).json()) == 1


def test_the_list_is_newest_first_and_can_be_filtered(client, admin_headers):
    send(client, **BOOKING)
    send(client, **QUOTE)
    listed = client.get("/api/inquiries", headers=admin_headers).json()
    assert [i["kind"] for i in listed] == ["quote", "booking"]
    first = listed[0]
    done = client.put(f"/api/inquiries/{first['inquiry_id']}", json={"status": "handled"}, headers=admin_headers)
    assert done.status_code == 200 and done.json()["status"] == "handled"
    assert done.json()["updated_at"] >= first["updated_at"] and done.json()["name"] == "Ravi"
    handled = client.get("/api/inquiries?status=handled", headers=admin_headers).json()
    new = client.get("/api/inquiries?status=new", headers=admin_headers).json()
    assert [i["kind"] for i in handled] == ["quote"] and [i["kind"] for i in new] == ["booking"]
    assert client.get("/api/inquiries?status=bogus", headers=admin_headers).status_code == 422


def test_status_can_only_be_new_or_handled(client, admin_headers):
    send(client, **QUOTE)
    iid = client.get("/api/inquiries", headers=admin_headers).json()[0]["inquiry_id"]
    for body in ({"status": "deleted"}, {}, {"status": "new", "name": "x"}):
        assert client.put(f"/api/inquiries/{iid}", json=body, headers=admin_headers).status_code == 422


def test_delete_removes_it_and_a_second_delete_is_404(client, admin_headers):
    send(client, **QUOTE)
    iid = client.get("/api/inquiries", headers=admin_headers).json()[0]["inquiry_id"]
    assert client.delete(f"/api/inquiries/{iid}", headers=admin_headers).status_code == 204
    assert client.delete(f"/api/inquiries/{iid}", headers=admin_headers).status_code == 404
    assert client.put(f"/api/inquiries/{iid}", json={"status": "new"}, headers=admin_headers).status_code == 404
    assert client.get("/api/inquiries", headers=admin_headers).json() == []


def test_each_tenant_sees_only_its_own_enquiries(client, admin_headers):
    send(client, **BOOKING)
    other = bearer(forge(tenant_id="other-tenant"))
    assert client.get("/api/inquiries", headers=other).json() == []
    mine = client.get("/api/inquiries", headers=admin_headers).json()[0]["inquiry_id"]
    assert client.delete(f"/api/inquiries/{mine}", headers=other).status_code == 404
    assert client.put(f"/api/inquiries/{mine}", json={"status": "handled"}, headers=other).status_code == 404
    assert len(client.get("/api/inquiries", headers=admin_headers).json()) == 1
