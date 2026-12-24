"""Regression tests: audit issues 6, 7, 11, 13, 14 and the Low API issues.

Who may use the API at all is covered by test_access.py.
"""
import asyncio
import base64
import configparser
import json
import time
from unittest import mock

import httpx
import pytest
from dotenv import dotenv_values

import config
import customer_service
import main
import migrate_credentials

FORM = {"name": "A", "email": "a@b.co", "mobile": "12345678"}
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32


# --- 6: errors the UI can show ---------------------------------------------

def test_errors_are_json_with_a_detail_message(authed_client):
    with mock.patch.object(customer_service, "list_customers",
                           side_effect=customer_service.AWSError("S3 bucket does not exist.")):
        r = authed_client.get("/customers")
    assert r.status_code == 502 and r.json() == {"detail": "S3 bucket does not exist."}
    with mock.patch.object(customer_service, "get_customer",
                           side_effect=customer_service.CustomerNotFoundError("Customer 'x' not found.")):
        r = authed_client.get("/customers/x")
    assert r.status_code == 404 and r.json()["detail"] == "Customer 'x' not found."


# --- 7: a slow upload must not stall other requests -------------------------

def test_slow_save_does_not_block_other_requests(admin_headers):
    def slow(*_args, **_kwargs):
        time.sleep(1.5)
        return customer_service.CustomerOut(id="1", image_key=None, image_url=None, **FORM)

    async def scenario():
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as client:
            start = time.perf_counter()
            saving = asyncio.create_task(client.post("/customers", data=FORM, headers=admin_headers))
            await asyncio.sleep(0.2)
            await client.get("/openapi.json")
            waited = time.perf_counter() - start
            assert (await saving).status_code == 201
            return waited

    with mock.patch.object(customer_service, "create_customer", side_effect=slow):
        assert asyncio.run(scenario()) < 1.0


# --- 11: mobile numbers -----------------------------------------------------

@pytest.mark.parametrize("mobile", ["call me 1234567", "1234567" + "x" * 1000, "1" * 16,
                                    "123456", "+1 234 567 8901 234 56", "12+3456789"])
def test_bad_mobile_numbers_are_rejected(authed_client, mobile):
    assert authed_client.post("/customers", data={**FORM, "mobile": mobile}).status_code == 422
    assert authed_client.put("/customers/1", data={"mobile": mobile}).status_code == 422


@pytest.mark.parametrize("mobile", ["9876543210", "+91 98765-43210", "(080) 2345 6789", "(+91) 98765.43210"])
def test_normal_mobile_formats_are_accepted(authed_client, resources, mobile):
    assert authed_client.post("/customers", data={**FORM, "mobile": mobile}).status_code == 201


# --- 13: size limit is enforced before the upload is processed ---------------

ORIGIN = {"Origin": "http://localhost:5173"}


def test_declared_oversize_upload_is_refused_early(authed_client, monkeypatch):
    monkeypatch.setattr(config, "MAX_IMAGE_SIZE_BYTES", 1024)
    with mock.patch.object(main, "_read_image") as read:
        r = authed_client.post("/customers", data=FORM, headers=ORIGIN,
                              files={"image": ("a.png", PNG + b"x" * 200_000, "image/png")})
    assert r.status_code == 413 and not read.called
    assert r.headers["access-control-allow-origin"] == ORIGIN["Origin"]


def test_chunked_oversize_upload_is_refused(authed_client, monkeypatch):
    monkeypatch.setattr(config, "MAX_IMAGE_SIZE_BYTES", 1024)
    chunks = (b"x" * 10_000 for _ in range(20))  # no Content-Length header
    with mock.patch.object(main, "_read_image") as read:
        r = authed_client.post("/customers", content=chunks,
                              headers={"Content-Type": "multipart/form-data; boundary=b"})
    assert r.status_code == 413 and not read.called


def test_upload_just_over_the_image_limit_is_413(authed_client, monkeypatch):
    monkeypatch.setattr(config, "MAX_IMAGE_SIZE_BYTES", 64)
    r = authed_client.post("/customers", data=FORM, files={"image": ("a.png", PNG + b"x" * 100, "image/png")})
    assert r.status_code == 413


# --- Low: next_token and WebP -----------------------------------------------

@pytest.mark.parametrize("value", [[1], {"other": "x"}, {"id": 5}, {"id": ""}, "text"])
def test_malformed_next_token_is_400(authed_client, value):
    token = base64.urlsafe_b64encode(json.dumps(value).encode()).decode()
    assert authed_client.get("/customers", params={"next_token": token}).status_code == 400


def test_wav_file_is_not_accepted_as_webp(authed_client):
    wav = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"0" * 16
    r = authed_client.post("/customers", data=FORM, files={"image": ("a.webp", wav, "image/webp")})
    assert r.status_code == 415


def test_real_webp_is_accepted(authed_client, resources):
    webp = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"0" * 16
    r = authed_client.post("/customers", data=FORM, files={"image": ("a.webp", webp, "image/webp")})
    assert r.status_code == 201


# --- 14: moving AWS keys out of the project folder ---------------------------

def env_and_store(tmp_path, existing=""):
    env = tmp_path / ".env"
    env.write_text("AWS_REGION=ap-south-1\nAWS_ACCESS_KEY_ID=AKIAEXAMPLE\n"
                   "AWS_SECRET_ACCESS_KEY=abc/def+ghi\nS3_BUCKET=b\n")
    store = tmp_path / "aws" / "credentials"
    if existing:
        store.parent.mkdir()
        store.write_text(existing)
    return env, store


def test_keys_move_to_the_aws_folder_and_other_profiles_stay(tmp_path):
    env, store = env_and_store(tmp_path, "[default]\naws_access_key_id = OTHER\n")
    message = migrate_credentials.migrate(env, store, verify=mock.Mock())
    values = dotenv_values(env)
    assert "AWS_ACCESS_KEY_ID" not in values and "AWS_SECRET_ACCESS_KEY" not in values
    assert values["AWS_PROFILE"] == "customer-management" and values["S3_BUCKET"] == "b"
    saved = configparser.RawConfigParser()
    saved.read(store)
    assert saved["customer-management"]["aws_secret_access_key"] == "abc/def+ghi"
    assert saved["default"]["aws_access_key_id"] == "OTHER"
    assert "abc/def+ghi" not in message


def test_nothing_changes_when_aws_rejects_the_keys(tmp_path):
    env, store = env_and_store(tmp_path)
    before = env.read_text()
    with pytest.raises(RuntimeError):
        migrate_credentials.migrate(env, store, verify=mock.Mock(side_effect=RuntimeError("bad key")))
    assert env.read_text() == before and not store.exists()


def test_an_existing_profile_is_never_overwritten(tmp_path):
    env, store = env_and_store(tmp_path, "[customer-management]\naws_access_key_id = OTHER\n")
    before = env.read_text(), store.read_text()
    with pytest.raises(ValueError):
        migrate_credentials.migrate(env, store, verify=mock.Mock())
    assert (env.read_text(), store.read_text()) == before
