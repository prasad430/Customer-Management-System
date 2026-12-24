"""Regression tests from the second review pass.

* The last-administrator scan reads consistently, so the two-administrators check sees the other request.
* The customer re-read after a conflict is consistent too (it must see a write whose reply was lost).
* Every spelling of this computer is one key for the register and enquiry limits.
* set_admin.py: a read-only .env leaves no temporary file behind, and a value holding a character that
  ``str.splitlines`` would split on is written back unchanged.
"""
import os
import stat

import pytest
from fastapi import Request
from fastapi.testclient import TestClient

import access
import customer_service
import database
import main
import set_admin
import user_service
from test_review_users import make_admin  # noqa: F401 - same helper as the other account tests


# ------------------------------------------------------------------ consistent reads

def test_the_account_scans_ask_for_a_consistent_read(resources, make_user):
    user_id, _ = make_admin(make_user, "alice")  # set-up scans are not what is being checked
    seen = []
    client = database.get_dynamodb().client
    real = client.scan

    def spy(**kwargs):
        seen.append(kwargs.get("ConsistentRead"))
        return real(**kwargs)

    client.scan = spy
    try:
        user_service._other_active_administrators(user_id, "test-tenant")
    finally:
        del client.scan
    # the check the two-administrators rollback relies on: it must see what another request just wrote
    assert seen and all(flag is True for flag in seen), seen


def test_the_customer_re_read_is_consistent(resources, monkeypatch):
    made = customer_service.create_customer("Asha", "asha@example.com", "+91 98765 43210")
    flags = []
    real = database.Table.get_item

    def spy(self, Key, ConsistentRead=False):
        flags.append(ConsistentRead)
        return real(self, Key=Key, ConsistentRead=ConsistentRead)

    monkeypatch.setattr(database.Table, "get_item", spy)
    assert customer_service._fetch(made.id)["id"] == made.id
    assert flags == [True]


# ------------------------------------------------------------------ one key for this computer

def request_from(address: str) -> Request:
    return Request({"type": "http", "client": (address, 50000), "headers": []})


@pytest.mark.parametrize("address", ["127.0.0.1", "::1", "::ffff:127.0.0.1", "::ffff:7f00:1"])
def test_every_spelling_of_this_computer_is_one_rate_limit_key(address):
    assert access.rate_limit_key(request_from(address)) == "127.0.0.1"


def test_other_addresses_keep_their_own_key():
    assert access.rate_limit_key(request_from("10.0.0.5")) == "10.0.0.5"
    assert access.rate_limit_key(request_from("::ffff:10.0.0.5")) == "10.0.0.5"
    assert access.rate_limit_key(request_from("10.0.0.5")) != access.rate_limit_key(request_from("10.0.0.6"))


def test_alternating_the_address_spelling_does_not_multiply_the_register_allowance(resources):
    spellings = ["127.0.0.1", "::1", "::ffff:127.0.0.1"]
    statuses = []
    for i in range(12):
        client = TestClient(main.app, base_url="http://localhost", client=(spellings[i % 3], 50000),
                            raise_server_exceptions=False)
        r = client.post("/api/auth/register", json={"username": f"user{i}", "email": f"user{i}@example.com",
                                                    "password": "correct horse battery"})
        statuses.append(r.status_code)
    assert statuses == [201] * 10 + [429] * 2


# ------------------------------------------------------------------ set_admin.py

@pytest.fixture
def env_path(tmp_path, monkeypatch):
    path = tmp_path / ".env"
    path.write_bytes(b"AWS_REGION=ap-south-1\nS3_BUCKET=keep-me\n")
    monkeypatch.setattr(set_admin, "ENV_FILE", path)
    return path


def test_a_failed_replace_of_a_read_only_env_leaves_no_temporary_file(env_path, monkeypatch):
    def refuse(src, dst):
        raise PermissionError("the old .env is read-only")

    def copy_a_read_only_mode(src, dst):
        os.chmod(dst, stat.S_IREAD)  # what copying a read-only .env's mode does to the temporary file

    monkeypatch.setattr(set_admin.os, "replace", refuse)
    monkeypatch.setattr(set_admin.shutil, "copymode", copy_a_read_only_mode)
    with pytest.raises(PermissionError):
        set_admin.write_lines(["AUTH_SECRET='a-secret-that-must-not-be-left-behind'"])
    assert [p.name for p in env_path.parent.iterdir()] == [".env"]
    assert env_path.read_bytes() == b"AWS_REGION=ap-south-1\nS3_BUCKET=keep-me\n"  # the old file is whole


@pytest.mark.parametrize("odd", [" ", "\x0c", "\x0b", "\x85", " "])
def test_a_value_holding_a_unicode_line_break_survives_a_rewrite(env_path, odd):
    env_path.write_bytes(f"NOTE=before{odd}after\nS3_BUCKET=keep-me\n".encode("utf-8"))
    lines = set_admin.read_lines()
    assert lines == [f"NOTE=before{odd}after", "S3_BUCKET=keep-me"]
    set_admin.write_lines(set_admin.put(lines, "AUTH_SECRET", "x" * 40))
    assert f"NOTE=before{odd}after" in env_path.read_bytes().decode("utf-8").split("\n")


def test_crlf_lines_are_read_without_the_carriage_return(env_path):
    env_path.write_bytes(b"A=1\r\nB=2\r\n")
    assert set_admin.read_lines() == ["A=1", "B=2"]
    set_admin.write_lines(set_admin.put(set_admin.read_lines(), "C", "3"))
    assert env_path.read_bytes() == b"A=1\r\nB=2\r\nC='3'\r\n"


def test_an_empty_or_missing_env_reads_as_no_lines(env_path):
    env_path.write_bytes(b"")
    assert set_admin.read_lines() == []
    env_path.unlink()
    assert set_admin.read_lines() == []
