"""Regression tests for the code-review fixes in the setup and check scripts.

create_resources, set_admin, seed_menus, check_admin_login and webapp_test. Everything runs on moto,
temporary files or a mocked HTTP transport: nothing real is touched.
"""
import io
import os
import re
import sys
from unittest import mock

import httpx
import pytest
from botocore.exceptions import ClientError

import check_admin_login
import config
import create_resources
import menu_service
import models
import seed_menus
import set_admin
from conftest import BACKEND

sys.path.insert(0, str(BACKEND.parent))
import webapp_test  # noqa: E402

TENANT = config.DEFAULT_TENANT_ID
BUCKET = config.S3_BUCKET


def denied(operation: str, code: str = "AccessDenied") -> ClientError:
    return ClientError({"Error": {"Code": code, "Message": "no"}}, operation)


class Spy:
    """A client that lets chosen calls fail and counts every call, delegating the rest."""

    def __init__(self, client, fail=None):
        self._client, self.calls, self._fail = client, [], fail or {}

    def __getattr__(self, name):
        real = getattr(self._client, name)
        if not callable(real):
            return real

        def call(*args, **kwargs):
            self.calls.append(name)
            if name in self._fail:
                raise self._fail[name]
            return real(*args, **kwargs)
        return call


def use_spy(monkeypatch, service="s3", fail=None) -> Spy:
    real = create_resources.get_client(service)
    spy = Spy(real, fail)
    original = create_resources.get_client
    monkeypatch.setattr(create_resources, "get_client",
                        lambda name: spy if name == service else original(name))
    return spy


# ------------------------------------------------------------------ create_resources.create_bucket

def test_a_new_bucket_is_private_versioned_and_cleaned_up():
    create_resources.create_bucket()
    s3 = create_resources.get_client("s3")
    block = s3.get_public_access_block(Bucket=BUCKET)["PublicAccessBlockConfiguration"]
    assert all(block.values()) and len(block) == 4
    assert s3.get_bucket_versioning(Bucket=BUCKET)["Status"] == "Enabled"
    rule = s3.get_bucket_lifecycle_configuration(Bucket=BUCKET)["Rules"][0]
    assert rule["NoncurrentVersionExpiration"]["NoncurrentDays"] == create_resources.NONCURRENT_VERSION_DAYS
    assert rule["AbortIncompleteMultipartUpload"]["DaysAfterInitiation"] == create_resources.ABORT_MULTIPART_DAYS
    assert rule["Status"] == "Enabled"


def test_an_existing_bucket_is_reported_and_left_exactly_as_it_is(capsys):
    s3 = create_resources.get_client("s3")
    s3.create_bucket(Bucket=BUCKET)  # somebody's own bucket: no block, no versioning, no rules
    create_resources.create_bucket()
    with pytest.raises(ClientError) as no_block:
        s3.get_public_access_block(Bucket=BUCKET)
    assert no_block.value.response["Error"]["Code"] == "NoSuchPublicAccessBlockConfiguration"
    assert "Status" not in s3.get_bucket_versioning(Bucket=BUCKET)
    with pytest.raises(ClientError) as no_rules:
        s3.get_bucket_lifecycle_configuration(Bucket=BUCKET)
    assert no_rules.value.response["Error"]["Code"] == "NoSuchLifecycleConfiguration"
    out = capsys.readouterr().out
    assert "left as it is" in out and "no public access block" in out and "by hand" in out


def test_an_existing_bucket_is_never_written_to(monkeypatch):
    create_resources.get_client("s3").create_bucket(Bucket=BUCKET)
    spy = use_spy(monkeypatch)
    create_resources.create_bucket()
    assert not [c for c in spy.calls if c.startswith(("put_", "create_", "delete_"))]


def test_a_hardened_existing_bucket_is_reported_as_fine(capsys):
    create_resources.create_bucket()
    capsys.readouterr()
    create_resources.create_bucket()  # second run: nothing to do, nothing changed
    out = capsys.readouterr().out
    assert "all public access is blocked" in out and "versioning Enabled" in out and "by hand" not in out


def test_a_report_on_an_existing_bucket_survives_missing_read_permission(monkeypatch, capsys):
    create_resources.get_client("s3").create_bucket(Bucket=BUCKET)
    spy = use_spy(monkeypatch, fail={"get_public_access_block": denied("GetPublicAccessBlock"),
                                     "get_bucket_versioning": denied("GetBucketVersioning")})
    create_resources.create_bucket()
    assert "AccessDenied" in capsys.readouterr().out
    assert not [c for c in spy.calls if c.startswith("put_")]


@pytest.mark.parametrize("code", ["403", "301", "400"])
def test_a_head_bucket_answer_other_than_missing_stops_without_creating(monkeypatch, capsys, code):
    spy = use_spy(monkeypatch, fail={"head_bucket": denied("HeadBucket", code)})
    with pytest.raises(SystemExit) as stopped:
        create_resources.create_bucket()
    assert stopped.value.code == 1
    assert "Nothing was created or changed" in capsys.readouterr().out
    assert not [c for c in spy.calls if c.startswith(("put_", "create_"))]


@pytest.mark.parametrize("code", ["404", "NoSuchBucket", "NotFound"])
def test_only_a_missing_answer_means_the_bucket_is_created(monkeypatch, code):
    spy = use_spy(monkeypatch, fail={"head_bucket": denied("HeadBucket", code)})
    create_resources.create_bucket()
    assert "create_bucket" in spy.calls and "put_public_access_block" in spy.calls


def test_a_failed_bucket_creation_exits_with_a_clear_message(monkeypatch, capsys):
    use_spy(monkeypatch, fail={"create_bucket": denied("CreateBucket", "BucketAlreadyExists")})
    with pytest.raises(SystemExit) as stopped:
        create_resources.create_bucket()
    assert stopped.value.code == 1 and "BucketAlreadyExists" in capsys.readouterr().out


def test_a_new_bucket_that_cannot_be_secured_is_reported_as_failed(monkeypatch, capsys):
    use_spy(monkeypatch, fail={"put_public_access_block": denied("PutPublicAccessBlock")})
    with pytest.raises(SystemExit) as stopped:
        create_resources.create_bucket()
    assert stopped.value.code == 1 and "by hand" in capsys.readouterr().out


def test_a_refused_lifecycle_rule_does_not_stop_setup(monkeypatch, capsys):
    use_spy(monkeypatch, fail={"put_bucket_lifecycle_configuration": denied("PutLifecycle")})
    create_resources.create_bucket()
    s3 = create_resources.get_client("s3")
    assert s3.get_bucket_versioning(Bucket=BUCKET)["Status"] == "Enabled"
    assert "clean-up rule" in capsys.readouterr().out


def test_the_docstring_names_all_seven_tables():
    assert "all seven tables" in create_resources.__doc__ and "all three" not in create_resources.__doc__


# ------------------------------------------------------------------ enable_ttl and seed_roles failure paths

def test_a_failing_ttl_lookup_is_reported_and_does_not_raise(monkeypatch, capsys):
    create_resources._create_plain_table(config.USERS_TABLE, "user_id")
    use_spy(monkeypatch, "dynamodb", fail={"describe_time_to_live": denied("DescribeTimeToLive", "InternalServerError")})
    create_resources.enable_ttl(config.USERS_TABLE)
    out = capsys.readouterr().out
    assert "Could not turn on time-to-live" in out and "InternalServerError" in out


def test_ttl_on_a_missing_table_is_reported_not_raised(capsys):
    create_resources.enable_ttl("NoSuchTable")
    assert "Could not turn on time-to-live" in capsys.readouterr().out


def test_ttl_on_another_attribute_is_switched_not_skipped(monkeypatch):
    create_resources._create_plain_table(config.USERS_TABLE, "user_id")
    create_resources.enable_ttl(config.USERS_TABLE, "expires")
    spy = use_spy(monkeypatch, "dynamodb")
    create_resources.enable_ttl(config.USERS_TABLE, "ttl")
    assert "update_time_to_live" in spy.calls


def test_a_refused_role_write_stops_with_exit_code_1(monkeypatch, capsys):
    create_resources.create_roles_table()
    use_spy(monkeypatch, "dynamodb", fail={"put_item": denied("PutItem", "AccessDeniedException")})
    with pytest.raises(SystemExit) as stopped:
        create_resources.seed_roles()
    assert stopped.value.code == 1 and "DynamoDB error" in capsys.readouterr().out


def test_seeding_roles_leaves_an_edited_role_alone(capsys):
    create_resources.create_roles_table()
    client = create_resources.get_client("dynamodb")
    client.put_item(TableName=config.ROLES_TABLE, Item={"role_id": {"S": "admin"}, "description": {"S": "mine"}})
    create_resources.seed_roles()
    stored = client.get_item(TableName=config.ROLES_TABLE, Key={"role_id": {"S": "admin"}})["Item"]
    assert stored["description"]["S"] == "mine" and "already exists" in capsys.readouterr().out
    assert client.get_item(TableName=config.ROLES_TABLE, Key={"role_id": {"S": "user"}}).get("Item")


def test_creating_a_table_with_another_error_exits_non_zero(monkeypatch, capsys):
    use_spy(monkeypatch, "dynamodb", fail={"create_table": denied("CreateTable", "AccessDeniedException")})
    with pytest.raises(SystemExit) as stopped:
        create_resources.create_table()
    assert stopped.value.code == 1


# ------------------------------------------------------------------ set_admin: atomic write, export lines, shared rules

@pytest.fixture
def env_file(tmp_path, monkeypatch):
    path = tmp_path / ".env"
    path.write_bytes(b"AWS_REGION=ap-south-1\r\n# keep\r\nS3_BUCKET=keep-me\r\n")
    monkeypatch.setattr(set_admin, "ENV_FILE", path)
    monkeypatch.setattr(set_admin.auth, "_ITERATIONS", 1000)
    monkeypatch.setattr(set_admin.auth.hash_password, "__kwdefaults__", {"iterations": 1000})
    return path


def run_admin(monkeypatch, *args, password=None):
    monkeypatch.setattr(sys, "argv", ["set_admin.py", *args])
    if password is not None:
        monkeypatch.setattr(sys, "stdin", io.StringIO(password + "\n"))
    set_admin.main()


def test_env_is_replaced_atomically_never_truncated_in_place(env_file, monkeypatch):
    before = env_file.read_bytes()
    seen = {}
    real_replace = os.replace

    def replace(src, dst):
        seen["old_whole_until_swap"] = env_file.read_bytes() == before  # not yet touched
        seen["temp_in_same_folder"] = os.path.dirname(src) == os.path.dirname(dst)
        return real_replace(src, dst)

    monkeypatch.setattr(os, "replace", replace)
    run_admin(monkeypatch, "--username", "owner", "--password-stdin", password="a-long-enough-pass")
    assert seen == {"old_whole_until_swap": True, "temp_in_same_folder": True}
    assert b"ADMIN_USERNAME='owner'" in env_file.read_bytes()
    assert [p.name for p in env_file.parent.iterdir()] == [".env"]  # no temp file left behind


def test_a_failed_write_leaves_the_old_env_whole_and_no_temp_file(env_file, monkeypatch):
    before = env_file.read_bytes()
    monkeypatch.setattr(os, "replace", mock.Mock(side_effect=PermissionError("locked")))
    with pytest.raises(PermissionError):
        run_admin(monkeypatch, "--username", "owner", "--password-stdin", password="a-long-enough-pass")
    assert env_file.read_bytes() == before
    assert [p.name for p in env_file.parent.iterdir()] == [".env"]


def test_line_endings_and_bom_are_kept(env_file, monkeypatch):
    run_admin(monkeypatch, "--username", "owner", "--password-stdin", password="a-long-enough-pass")
    data = env_file.read_bytes()
    assert b"\r\n" in data and not re.search(rb"(?<!\r)\n", data)
    env_file.write_bytes(b"\xef\xbb\xbfS3_BUCKET=x\n")
    run_admin(monkeypatch, "--username", "owner", "--password-stdin", password="a-long-enough-pass")
    data = env_file.read_bytes()
    assert data.startswith(b"\xef\xbb\xbf") and b"\r\n" not in data and b"S3_BUCKET=x" in data


def test_file_permissions_are_kept(env_file, monkeypatch):
    if os.name == "nt":
        pytest.skip("POSIX permission bits only")
    env_file.chmod(0o640)
    run_admin(monkeypatch, "--username", "owner", "--password-stdin", password="a-long-enough-pass")
    assert (env_file.stat().st_mode & 0o777) == 0o640


def test_an_export_line_is_replaced_not_duplicated(env_file, monkeypatch):
    env_file.write_bytes(b"export ADMIN_USERNAME=old\nexport AUTH_SECRET=oldsecret\nS3_BUCKET=keep-me\n")
    run_admin(monkeypatch, "--username", "owner", "--password-stdin", password="a-long-enough-pass")
    text = env_file.read_text(encoding="utf-8")
    assert text.count("ADMIN_USERNAME") == 1 and text.count("AUTH_SECRET") == 1
    assert "export ADMIN_USERNAME='owner'" in text and "oldsecret" not in text and "S3_BUCKET=keep-me" in text


def test_put_drops_repeated_names_and_ignores_comments():
    lines = ["# AUTH_SECRET=commented", "AUTH_SECRET=a", "X=1", "export AUTH_SECRET=b"]
    assert set_admin.put(lines, "AUTH_SECRET", "new") == ["# AUTH_SECRET=commented", "AUTH_SECRET='new'", "X=1"]
    assert set_admin.put(["X=1"], "AUTH_SECRET", "n") == ["X=1", "AUTH_SECRET='n'"]


def test_revoke_also_removes_export_lines(env_file, monkeypatch):
    env_file.write_bytes(b"export ADMIN_USERNAME=o\nexport ADMIN_PASSWORD_HASH=h\nAUTH_SECRET=s\nS3_BUCKET=k\n")
    run_admin(monkeypatch, "--revoke")
    assert env_file.read_text(encoding="utf-8") == "S3_BUCKET=k\n"


def test_current_value_sees_export_lines():
    assert set_admin.current_value(["export ADMIN_USERNAME='owner'"], "ADMIN_USERNAME") == "owner"


def test_set_admin_uses_the_shared_password_rules():
    assert set_admin.password_problem is models.password_problem


def test_a_password_over_the_length_cap_is_refused(env_file, monkeypatch):
    too_long = "ab" * (models.MAX_PASSWORD_LEN // 2 + 1)
    with pytest.raises(SystemExit) as stopped:
        run_admin(monkeypatch, "--username", "owner", "--password-stdin", password=too_long)
    assert str(models.MAX_PASSWORD_LEN) in str(stopped.value)
    assert b"ADMIN_PASSWORD_HASH" not in env_file.read_bytes()


# ------------------------------------------------------------------ seed_menus: complete a partial seed

@pytest.fixture
def menus_table(resources):
    return None


def urls():
    return [m.menu_url for m in menu_service.list_menus(TENANT)]


def test_a_seed_that_stopped_half_way_is_completed_by_running_it_again(menus_table):
    real = menu_service.create_menu
    calls = {"n": 0}

    def flaky(tenant, data):
        calls["n"] += 1
        if calls["n"] == 6:
            raise RuntimeError("network dropped")
        return real(tenant, data)

    with mock.patch.object(menu_service, "create_menu", side_effect=flaky):
        with pytest.raises(RuntimeError):
            seed_menus.seed(TENANT)
    assert len(urls()) == 5
    assert seed_menus.seed(TENANT) == 0  # a plain run never changes a tenant that has menus
    assert seed_menus.seed(TENANT, complete=True) == len(seed_menus.ORIGINAL_MENUS) - 5
    assert sorted(urls()) == sorted(url for _, url, _ in seed_menus.ORIGINAL_MENUS)  # each exactly once
    assert seed_menus.seed(TENANT, complete=True) == 0


def test_completing_a_seed_does_not_touch_the_menus_that_exist(menus_table):
    first = seed_menus.ORIGINAL_MENUS[0]
    made = menu_service.create_menu(TENANT, models.MenuCreate(
        menu_name="Renamed by admin", menu_url=first[1], display_order=1, status="inactive"))
    created = seed_menus.seed(TENANT, complete=True)
    assert created == len(seed_menus.ORIGINAL_MENUS) - 1
    kept = next(m for m in menu_service.list_menus(TENANT) if m.menu_id == made.menu_id)
    assert (kept.menu_name, kept.status) == ("Renamed by admin", "inactive")
    assert urls().count(first[1]) == 1


def test_a_hand_made_website_is_still_left_alone(menus_table):
    menu_service.create_menu(TENANT, models.MenuCreate(menu_name="Mine", menu_url="/mine"))
    assert seed_menus.seed(TENANT) == 0
    assert seed_menus.seed(TENANT, complete=True) == 0
    assert urls() == ["/mine"]


def test_seed_matches_addresses_loosely_like_add_register(menus_table):
    menu_service.create_menu(TENANT, models.MenuCreate(menu_name="Delhi trips", menu_url="/Delhi/"))
    seed_menus.seed(TENANT, complete=True)
    assert [u.lower().rstrip("/") for u in urls()].count("/delhi") == 1


def test_a_plain_seed_does_not_bring_back_a_menu_the_admin_deleted(menus_table):
    assert seed_menus.seed(TENANT) == len(seed_menus.ORIGINAL_MENUS)
    gone = next(m for m in menu_service.list_menus(TENANT) if m.menu_url == "/delhi")
    menu_service.delete_menu(TENANT, gone.menu_id)
    assert seed_menus.seed(TENANT) == 0
    assert "/delhi" not in urls()


# ------------------------------------------------------------------ check_admin_login with a mocked transport

class Backend:
    """A fake backend for check_admin_login. ``break_on`` makes that path fail at the network level."""

    def __init__(self, break_on=None, login_status=200):
        self.requests, self.break_on, self.login_status, self.signed_out = [], break_on, login_status, False

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        self.requests.append((request.method, path))
        if path == self.break_on:
            raise httpx.ReadTimeout("slow", request=request)
        if path == "/health":
            return httpx.Response(200, json={"status": "ok", "dynamodb": "connected"})
        if path == "/api/auth/login":
            if self.login_status != 200:
                return httpx.Response(self.login_status, json={"detail": "no"})
            return httpx.Response(200, json={"access_token": "SECRET-TOKEN-VALUE", "role": "admin"})
        if path == "/api/auth/logout":
            self.signed_out = True
            return httpx.Response(204)
        if self.signed_out:
            return httpx.Response(401, json={"detail": "signed out"})
        if path == "/api/auth/me":
            return httpx.Response(200, json={"role": "admin"})
        return httpx.Response(200, json=[])


@pytest.fixture
def run_check(monkeypatch):
    real_client = httpx.Client

    def run(backend: Backend, base="http://localhost:9000"):
        monkeypatch.setattr(httpx, "Client", lambda **kw: real_client(transport=httpx.MockTransport(backend), **kw))
        monkeypatch.setattr("builtins.input", lambda prompt="": "owner")
        monkeypatch.setattr(sys, "stdin", io.StringIO("a-very-secret-password\n"))
        return check_admin_login.main(base)
    return run


def test_check_login_passes_against_a_healthy_backend(run_check, capsys):
    backend = Backend()
    assert run_check(backend) == 0
    out = capsys.readouterr().out
    assert "FAIL  " not in out and "9 passed, 0 failed" in out
    assert "a-very-secret-password" not in out and "SECRET-TOKEN-VALUE" not in out


def test_a_failure_mid_run_still_signs_the_token_out_and_exits_non_zero(run_check, capsys):
    backend = Backend(break_on="/api/users")
    assert run_check(backend) == 1
    out = capsys.readouterr().out
    assert ("POST", "/api/auth/logout") in backend.requests and backend.signed_out
    assert "FAIL  every request completed" in out and "ReadTimeout" in out
    assert "PASS  the token was signed out after the failure" in out
    assert "a-very-secret-password" not in out and "SECRET-TOKEN-VALUE" not in out
    assert "Traceback" not in out


def test_a_failed_sign_out_after_a_failure_is_reported(run_check, capsys):
    backend = Backend(break_on="/api/menus")
    real = backend.__call__

    def both_break(request):
        if request.url.path == "/api/auth/logout":
            raise httpx.ConnectError("gone", request=request)
        return real(request)

    assert run_check(both_break) == 1
    assert "FAIL  the token was signed out after the failure" in capsys.readouterr().out


def test_the_sign_in_request_failing_is_a_clear_fail_line(run_check, capsys):
    assert run_check(Backend(break_on="/api/auth/login")) == 1
    out = capsys.readouterr().out
    assert "FAIL  the sign-in exchange completed" in out and "Traceback" not in out


def test_a_refused_sign_in_stops_with_fail(run_check, capsys):
    assert run_check(Backend(login_status=401)) == 1
    out = capsys.readouterr().out
    assert "FAIL  administrator signs in" in out and "refused" in out


def test_an_unreachable_backend_is_reported(run_check, capsys):
    assert run_check(Backend(break_on="/health")) == 2
    assert "Cannot reach the backend" in capsys.readouterr().out


def test_a_password_is_never_sent_over_plain_http_to_another_host(run_check, capsys):
    backend = Backend()
    assert run_check(backend, "http://example.com") == 2
    assert backend.requests == [] and "Refusing" in capsys.readouterr().out


# ------------------------------------------------------------------ webapp_test: target guard and cleanup lookup

@pytest.mark.parametrize("urls", [
    ("http://localhost:5173", "http://localhost:9000"),
    ("http://127.0.0.1:5173", "http://[::1]:9000"),
    ("https://app.example.com", "https://api.example.com"),
])
def test_local_and_https_targets_are_accepted(urls):
    assert webapp_test.unsafe_target(*urls) == ""


@pytest.mark.parametrize("urls", [
    ("http://localhost:5173", "http://api.example.com"),
    ("http://app.example.com", "http://localhost:9000"),
    ("http://192.168.1.20:5173", "http://localhost:9000"),
    ("ftp://localhost", "http://localhost:9000"),
    ("localhost:9000", "http://localhost:9000"),
    ("http://localhost.evil.test", "http://localhost:9000"),
])
def test_other_http_targets_are_refused(urls):
    assert "Refusing" in webapp_test.unsafe_target(*urls)


def test_main_refuses_before_starting_a_browser(monkeypatch):
    monkeypatch.setattr(webapp_test, "API", "http://api.example.com")
    with pytest.raises(SystemExit) as stopped:
        webapp_test.main()
    assert "Refusing" in str(stopped.value)


class ListingRequest:
    """Pages of customers, as GET /customers returns them."""

    def __init__(self, pages, status=200):
        self.pages, self.status, self.calls = pages, status, []

    def get(self, url, params=None, headers=None):
        self.calls.append((url, dict(params or {}), headers))
        token = (params or {}).get("next_token")
        index = int(token) if token else 0
        body = {"customers": self.pages[index], "next_token": str(index + 1) if index + 1 < len(self.pages) else None}
        return type("R", (), {"status": self.status, "json": lambda self_: body})()


def test_the_customer_is_found_by_its_unique_name_and_email_across_pages():
    mine = {"id": "mine", "name": "Browser E2E 1-abc", "email": "browser-1-abc@customermail.dev"}
    same_name_other_email = {"id": "x", "name": "Browser E2E 1-abc", "email": "someone@else.dev"}
    other = {"id": "y", "name": "Real Customer", "email": "real@example.com"}
    request = ListingRequest([[other, same_name_other_email], [mine]])
    found = webapp_test.find_created_ids(request, "http://api", mine["name"], mine["email"], {"Authorization": "x"})
    assert found == ["mine"] and len(request.calls) == 2
    assert all(call[2] == {"Authorization": "x"} for call in request.calls)


def test_a_failed_listing_finds_nothing_and_deletes_nothing():
    assert webapp_test.find_created_ids(ListingRequest([[{"id": "a", "name": "n", "email": "e"}]], status=500),
                                        "http://api", "n", "e", {}) == []


def test_the_unique_name_is_not_a_plain_timestamp():
    source = (BACKEND.parent / "webapp_test.py").read_text(encoding="utf-8")
    assert "token_hex" in source and 'browser@customermail.dev' not in source


def test_cleanup_still_deletes_only_through_remove_created():
    source = (BACKEND.parent / "webapp_test.py").read_text(encoding="utf-8")
    assert source.count(".delete(") == 1 and "api_delete_all" not in source
