"""Move AWS keys out of the project's .env into ~/.aws/credentials.

The project folder is often synced or shared; ~/.aws is the standard private
place for AWS keys. The keys are verified from their new home *before* they are
removed from .env, and no existing AWS profile is ever overwritten.

Run:  python migrate_credentials.py
"""
import argparse
import configparser
import sys
from pathlib import Path

import boto3.session
from dotenv import dotenv_values, set_key, unset_key

PROFILE = "customer-management"
_KEYS = ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN")


def verify_with_aws(access_key: str, secret_key: str, token: str | None, region: str) -> None:
    """Read-only check that AWS accepts the keys. Raises if it does not."""
    session = boto3.session.Session(
        aws_access_key_id=access_key, aws_secret_access_key=secret_key,
        aws_session_token=token, region_name=region,
    )
    session.client("sts").get_caller_identity()


def migrate(env_path: Path, credentials_path: Path, profile: str = PROFILE,
            verify=verify_with_aws) -> str:
    env = dotenv_values(env_path)
    access_key, secret_key, token = (env.get(k) for k in _KEYS)
    if not access_key or not secret_key:
        return "No AWS keys in .env; nothing to move."

    store = configparser.RawConfigParser()
    store.read(credentials_path, encoding="utf-8")
    wanted = {"aws_access_key_id": access_key, "aws_secret_access_key": secret_key}
    if token:
        wanted["aws_session_token"] = token
    if store.has_section(profile) and dict(store[profile]) != wanted:
        raise ValueError(f"Profile '{profile}' already exists with other keys; nothing was changed.")

    verify(access_key, secret_key, token, env.get("AWS_REGION") or "us-east-1")

    if not store.has_section(profile):
        credentials_path.parent.mkdir(parents=True, exist_ok=True)
        block = "".join(f"{name} = {value}\n" for name, value in wanted.items())
        with credentials_path.open("a", encoding="utf-8") as fh:  # append: keep other profiles
            fh.write(f"\n[{profile}]\n{block}")

    saved = configparser.RawConfigParser()
    saved.read(credentials_path, encoding="utf-8")
    if not saved.has_section(profile) or dict(saved[profile]) != wanted:
        raise ValueError("The keys could not be read back; .env was not changed.")

    set_key(str(env_path), "AWS_PROFILE", profile, quote_mode="never")
    for name in _KEYS:
        if name in env:
            unset_key(str(env_path), name)
    return f"Moved the AWS keys to {credentials_path} (profile '{profile}')."


def main() -> None:
    parser = argparse.ArgumentParser(description="Move AWS keys from .env to ~/.aws/credentials.")
    parser.add_argument("--env-file", default=str(Path(__file__).with_name(".env")))
    parser.add_argument("--credentials-file", default=str(Path.home() / ".aws" / "credentials"))
    parser.add_argument("--profile", default=PROFILE)
    args = parser.parse_args()
    try:
        print(migrate(Path(args.env_file), Path(args.credentials_file), args.profile))
    except Exception as exc:  # noqa: BLE001 - show the reason, never the keys
        sys.exit(f"Not migrated ({type(exc).__name__}): {exc}")


if __name__ == "__main__":
    main()
