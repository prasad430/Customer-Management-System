"""The shared AWS session and clients: built once, safe across threads."""
import socket
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from threading import Barrier
from unittest import mock

import pytest
from boto3.dynamodb.conditions import Attr
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient

import config
import customer_service
import database
import main

THREADS = 32


def on_many_threads(job):
    """Run ``job(n)`` on THREADS threads that all start at the same moment."""
    start = Barrier(THREADS)

    def run(n):
        start.wait(timeout=30)
        return job(n)

    with ThreadPoolExecutor(THREADS) as pool:
        return list(pool.map(run, range(THREADS)))


def table():
    return database.get_dynamodb().Table(config.DYNAMODB_TABLE)


def test_many_threads_share_one_session_and_one_client_each():
    with mock.patch.object(database, "_new_session", wraps=database._new_session) as sessions:
        built = on_many_threads(lambda _: (database.get_dynamodb().client, database.get_s3(),
                                           database.has_credentials()))
    assert sessions.call_count == 1
    assert len({id(dynamodb) for dynamodb, _, _ in built}) == 1
    assert len({id(s3) for _, s3, _ in built}) == 1
    assert all(found for _, _, found in built)


def test_server_start_builds_the_clients_without_calling_aws():
    with mock.patch("botocore.client.BaseClient._make_api_call") as calls:
        with TestClient(main.app):
            assert database._dynamodb is not None and database._s3 is not None
    calls.assert_not_called()


def test_server_still_starts_when_aws_is_misconfigured(monkeypatch, caplog):
    monkeypatch.setenv("AWS_PROFILE", "no-such-profile")
    with TestClient(main.app):
        pass
    assert "Could not prepare the AWS clients" in caplog.text


def test_values_survive_a_round_trip(resources):
    item = {"id": "a", "text": "é", "count": Decimal("3"), "flag": True, "nothing": None,
            "list": ["x", Decimal("1.5")], "map": {"k": "v"}, "tags": {"one", "two"}}
    table().put_item(Item=item)

    assert table().get_item(Key={"id": "a"})["Item"] == item
    assert table().scan(Limit=10)["Items"] == [item]
    assert table().delete_item(Key={"id": "a"}, ReturnValues="ALL_OLD")["Attributes"] == item
    assert "Item" not in table().get_item(Key={"id": "a"})


def test_scan_pages_through_the_table(resources):
    for n in range(3):
        table().put_item(Item={"id": str(n)})
    first = table().scan(Limit=2)
    rest = table().scan(Limit=2, ExclusiveStartKey=first["LastEvaluatedKey"])

    assert sorted(i["id"] for i in first["Items"] + rest["Items"]) == ["0", "1", "2"]


def test_concurrent_conditional_writes_keep_their_own_conditions(resources):
    for n in range(THREADS):
        table().put_item(Item={"id": str(n), "name": f"name {n}", "mobile": f"{n}"})

    def write(n):
        # a condition with several placeholders, each specific to this thread
        matches = Attr("id").exists() & Attr("name").eq(f"name {n}") & Attr("mobile").eq(f"{n}")
        for _ in range(5):
            table().put_item(Item={"id": str(n), "name": f"name {n}", "mobile": f"{n}"},
                             ConditionExpression=matches)
        with pytest.raises(ClientError) as refused:
            table().put_item(Item={"id": str(n)}, ConditionExpression=Attr("name").eq("someone else"))
        return refused.value.response["Error"]["Code"]

    assert set(on_many_threads(write)) == {"ConditionalCheckFailedException"}


def test_concurrent_customer_edits_do_not_cross(resources):
    created = [customer_service.create_customer(f"C{n}", "c@example.com", "9876543210")
               for n in range(THREADS)]

    on_many_threads(lambda n: customer_service.update_customer(created[n].id, name=f"Edited {n}"))

    assert [customer_service.get_customer(c.id).name for c in created] == \
        [f"Edited {n}" for n in range(THREADS)]


def test_tests_cannot_reach_the_internet():
    with socket.socket() as sock:
        with pytest.raises(RuntimeError, match="must not connect"):
            sock.connect(("192.0.2.1", 443))  # a reserved documentation address
