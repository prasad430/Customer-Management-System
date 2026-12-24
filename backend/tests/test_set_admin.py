"""set_admin.py: a new password signs old sessions out, --rotate-secret keeps the password, --revoke removes it all.

These run on a temporary .env file, never the real one.
"""
import io
import sys

import pytest

import set_admin


@pytest.fixture
def env_file(tmp_path, monkeypatch):
    path = tmp_path / ".env"
    path.write_text("AWS_REGION=ap-south-1\n# a comment\nS3_BUCKET=keep-me\n", encoding="utf-8")
    monkeypatch.setattr(set_admin, "ENV_FILE", path)
    monkeypatch.setattr(set_admin.auth, "_ITERATIONS", 1000)  # fast hashing for the test
    monkeypatch.setattr(set_admin.auth.hash_password, "__kwdefaults__", {"iterations": 1000})
    return path


def run(monkeypatch, *args, password=None):
    monkeypatch.setattr(sys, "argv", ["set_admin.py", *args])
    if password is not None:
        monkeypatch.setattr(sys, "stdin", io.StringIO(password + "\n"))
    set_admin.main()


def values(path):
    lines = path.read_text(encoding="utf-8").splitlines()
    pairs = (line.partition("=") for line in lines if "=" in line and not line.startswith("#"))
    return {key: value.strip("'") for key, _, value in pairs}


def test_setting_a_password_writes_a_hash_and_keeps_other_lines(env_file, monkeypatch):
    run(monkeypatch, "--username", "owner", "--password-stdin", password="a-long-enough-pass")
    found = values(env_file)
    assert found["ADMIN_USERNAME"] == "owner"
    assert found["ADMIN_PASSWORD_HASH"].startswith("pbkdf2_sha256$")
    assert "a-long-enough-pass" not in env_file.read_text(encoding="utf-8")
    assert len(found["AUTH_SECRET"]) >= 32
    assert found["S3_BUCKET"] == "keep-me" and "# a comment" in env_file.read_text(encoding="utf-8")


def test_a_new_password_replaces_the_signing_secret(env_file, monkeypatch):
    run(monkeypatch, "--username", "owner", "--password-stdin", password="a-long-enough-pass")
    first = values(env_file)
    run(monkeypatch, "--username", "owner", "--password-stdin", password="another-long-pass")
    second = values(env_file)
    assert second["AUTH_SECRET"] != first["AUTH_SECRET"]
    assert second["ADMIN_PASSWORD_HASH"] != first["ADMIN_PASSWORD_HASH"]


def test_rotate_secret_keeps_the_password(env_file, monkeypatch):
    run(monkeypatch, "--username", "owner", "--password-stdin", password="a-long-enough-pass")
    first = values(env_file)
    run(monkeypatch, "--rotate-secret")
    second = values(env_file)
    assert second["AUTH_SECRET"] != first["AUTH_SECRET"]
    assert second["ADMIN_PASSWORD_HASH"] == first["ADMIN_PASSWORD_HASH"]
    assert second["ADMIN_USERNAME"] == "owner"


def test_rotate_secret_without_an_administrator_is_refused(env_file, monkeypatch):
    with pytest.raises(SystemExit) as stopped:
        run(monkeypatch, "--rotate-secret")
    assert "No administrator" in str(stopped.value)
    assert "AUTH_SECRET" not in values(env_file)


@pytest.mark.parametrize("password", ["short", "owner-owner-owner", "aaaaaaaaaaaaaaaa"])
def test_weak_passwords_are_refused(env_file, monkeypatch, password):
    with pytest.raises(SystemExit):
        run(monkeypatch, "--username", "owner-owner-owner" if password.startswith("owner") else "owner",
            "--password-stdin", password=password)
    assert "ADMIN_PASSWORD_HASH" not in values(env_file)


def test_revoke_removes_the_administrator_and_nothing_else(env_file, monkeypatch):
    run(monkeypatch, "--username", "owner", "--password-stdin", password="a-long-enough-pass")
    run(monkeypatch, "--revoke")
    found = values(env_file)
    assert not {"ADMIN_USERNAME", "ADMIN_PASSWORD_HASH", "AUTH_SECRET"} & set(found)
    assert found["S3_BUCKET"] == "keep-me" and found["AWS_REGION"] == "ap-south-1"
