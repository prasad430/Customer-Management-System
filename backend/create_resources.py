"""One-time AWS resource creation: the seven DynamoDB tables + a private S3 bucket.

Run:  python create_resources.py            (all seven tables, and the bucket)
      python create_resources.py --table    (customers table only)
      python create_resources.py --menus    (menus table only)
      python create_resources.py --inquiries (inquiries table only)
      python create_resources.py --auth     (Users, Roles and UserRoles tables only)
      python create_resources.py --content  (website content table only)
      python create_resources.py --bucket   (S3 only)

Safe to re-run: existing resources are left untouched. That includes an existing S3 bucket: it is
only inspected (read-only), never reconfigured; the privacy, versioning and clean-up settings are
applied to a bucket this script has just created.
"""
import argparse
import sys

import boto3
from botocore.exceptions import ClientError

import config


def create_table() -> None:
    ddb_client = get_client("dynamodb")
    ddb_resource = get_resource("dynamodb")
    table = config.DYNAMODB_TABLE
    try:
        ddb_client.create_table(
            TableName=table,
            AttributeDefinitions=[{"AttributeName": "id", "AttributeType": "S"}],
            KeySchema=[{"AttributeName": "id", "KeyType": "HASH"}],
            BillingMode="PAY_PER_REQUEST",
        )
        print(f"Creating DynamoDB table '{table}' — waiting for ACTIVE...")
        ddb_resource.Table(table).wait_until_exists()
        print(f"  DynamoDB table '{table}' is ACTIVE.")
    except ClientError as exc:
        if exc.response["Error"]["Code"] == "ResourceInUseException":
            print(f"  DynamoDB table '{table}' already exists — skipping.")
        else:
            print(f"  DynamoDB error: {exc}")
            sys.exit(1)


def _create_tenant_table(table: str, sort_key: str) -> None:
    """A table keyed by tenant_id (partition) and ``sort_key``, so one table serves many tenants."""
    try:
        get_client("dynamodb").create_table(
            TableName=table,
            AttributeDefinitions=[
                {"AttributeName": "tenant_id", "AttributeType": "S"},
                {"AttributeName": sort_key, "AttributeType": "S"},
            ],
            KeySchema=[
                {"AttributeName": "tenant_id", "KeyType": "HASH"},
                {"AttributeName": sort_key, "KeyType": "RANGE"},
            ],
            BillingMode="PAY_PER_REQUEST",
        )
        print(f"Creating DynamoDB table '{table}' \u2014 waiting for ACTIVE...")
        get_resource("dynamodb").Table(table).wait_until_exists()
        print(f"  DynamoDB table '{table}' is ACTIVE.")
    except ClientError as exc:
        if exc.response["Error"]["Code"] == "ResourceInUseException":
            print(f"  DynamoDB table '{table}' already exists \u2014 skipping.")
        else:
            print(f"  DynamoDB error: {exc}")
            sys.exit(1)


def create_menus_table() -> None:
    """The navigation-menu table: partition key tenant_id, sort key menu_id."""
    _create_tenant_table(config.MENUS_TABLE, "menu_id")


def create_inquiries_table() -> None:
    """Booking and quote requests: partition key tenant_id, sort key inquiry_id."""
    _create_tenant_table(config.INQUIRIES_TABLE, "inquiry_id")


def create_content_table() -> None:
    """The website's content and picture library: partition key tenant_id, sort key content_id."""
    _create_tenant_table(config.CONTENT_TABLE, "content_id")


def _create_plain_table(table: str, hash_key: str, range_key: str = "") -> None:
    """A table keyed by ``hash_key`` (and ``range_key`` when given). Existing tables are left alone."""
    keys = [(hash_key, "HASH")] + ([(range_key, "RANGE")] if range_key else [])
    try:
        get_client("dynamodb").create_table(
            TableName=table,
            AttributeDefinitions=[{"AttributeName": name, "AttributeType": "S"} for name, _ in keys],
            KeySchema=[{"AttributeName": name, "KeyType": kind} for name, kind in keys],
            BillingMode="PAY_PER_REQUEST",
        )
        print(f"Creating DynamoDB table '{table}' \u2014 waiting for ACTIVE...")
        get_resource("dynamodb").Table(table).wait_until_exists()
        print(f"  DynamoDB table '{table}' is ACTIVE.")
    except ClientError as exc:
        if exc.response["Error"]["Code"] == "ResourceInUseException":
            print(f"  DynamoDB table '{table}' already exists \u2014 skipping.")
        else:
            print(f"  DynamoDB error: {exc}")
            sys.exit(1)


def create_users_table() -> None:
    """Accounts: partition key user_id. (Unique email and username are kept as small claim items
    in the same table, written together with the account: see user_service.py. Signed-out tokens and
    failed-login counts are small items here too: see auth_state.py.)"""
    _create_plain_table(config.USERS_TABLE, "user_id")
    enable_ttl(config.USERS_TABLE)


def enable_ttl(table: str, attribute: str = "ttl") -> None:
    """Let DynamoDB delete this table's items once their ``ttl`` time has passed.

    The Users table also holds signed-out tokens and failed-login counts (see auth_state.py), which
    are worthless after a few minutes or at most the token's lifetime. This only switches on the
    clean-up; no item is read or changed. Safe to re-run. If the account may not change the setting,
    say so and carry on: the items are ignored once expired either way, they just pile up.
    """
    client = get_client("dynamodb")
    try:
        current = client.describe_time_to_live(TableName=table)["TimeToLiveDescription"]
        if current.get("TimeToLiveStatus") in ("ENABLED", "ENABLING") and current.get("AttributeName") == attribute:
            print(f"  Time-to-live on '{table}' is already on ({attribute}) \u2014 skipping.")
            return
        client.update_time_to_live(TableName=table, TimeToLiveSpecification={"Enabled": True, "AttributeName": attribute})
        print(f"  Turned on time-to-live on '{table}' (attribute '{attribute}') so expired sign-in records clean themselves up.")
    except ClientError as exc:
        print(f"  Could not turn on time-to-live on '{table}': {exc.response['Error']['Code']}. "
              f"Enable it in the DynamoDB console (attribute '{attribute}'); the app works without it.")


def create_roles_table() -> None:
    """Roles: partition key role_id."""
    _create_plain_table(config.ROLES_TABLE, "role_id")


def create_user_roles_table() -> None:
    """Which account holds which role: partition key user_id, sort key role_id, so one account
    cannot hold a role twice and all roles of an account are one query."""
    _create_plain_table(config.USER_ROLES_TABLE, "user_id", "role_id")


def seed_roles() -> None:
    """Make sure the roles every site needs (admin, user) exist. Existing ones are not touched."""
    from datetime import datetime, timezone
    from models import DEFAULT_ROLES
    client = get_client("dynamodb")
    for role_id, description in DEFAULT_ROLES:
        item = {"role_id": {"S": role_id}, "role_name": {"S": role_id}, "description": {"S": description},
                "created_at": {"S": datetime.now(timezone.utc).isoformat(timespec="milliseconds")}}
        try:
            client.put_item(TableName=config.ROLES_TABLE, Item=item,
                            ConditionExpression="attribute_not_exists(role_id)")
            print(f"  Added the '{role_id}' role.")
        except ClientError as exc:
            if exc.response["Error"]["Code"] != "ConditionalCheckFailedException":
                print(f"  DynamoDB error: {exc}")
                sys.exit(1)
            print(f"  The '{role_id}' role already exists \u2014 skipping.")


def create_auth_tables() -> None:
    """The three account tables, and the two roles every site needs (admin and user)."""
    create_users_table()
    create_roles_table()
    create_user_roles_table()
    seed_roles()


# head_bucket answers a missing bucket with a bare HTTP status, so "404" is the usual code
_MISSING_BUCKET_CODES = ("404", "NoSuchBucket", "NotFound")
NONCURRENT_VERSION_DAYS = 30  # how long a replaced or deleted photo stays recoverable
ABORT_MULTIPART_DAYS = 7
_PUBLIC_ACCESS_BLOCK = {
    "BlockPublicAcls": True,
    "IgnorePublicAcls": True,
    "BlockPublicPolicy": True,
    "RestrictPublicBuckets": True,
}


def _error_code(exc: ClientError) -> str:
    return str(exc.response.get("Error", {}).get("Code", ""))


def _harden_new_bucket(s3, bucket: str) -> None:
    """Privacy, versioning and clean-up for a bucket this script has just created."""
    try:
        s3.put_public_access_block(Bucket=bucket, PublicAccessBlockConfiguration=_PUBLIC_ACCESS_BLOCK)
        s3.put_bucket_versioning(Bucket=bucket, VersioningConfiguration={"Status": "Enabled"})
    except ClientError as exc:
        print(f"  Could not secure the new bucket '{bucket}': {_error_code(exc)}. "
              "Block public access and enable versioning on it by hand before storing photos.")
        sys.exit(1)
    print(f"  Public access blocked; versioning enabled on '{bucket}'.")
    try:
        s3.put_bucket_lifecycle_configuration(
            Bucket=bucket,
            LifecycleConfiguration={"Rules": [{
                "ID": "expire-old-versions",
                "Status": "Enabled",
                "Filter": {"Prefix": ""},
                # versioning keeps every replaced or deleted photo; this stops them piling up for ever
                "NoncurrentVersionExpiration": {"NoncurrentDays": NONCURRENT_VERSION_DAYS},
                "AbortIncompleteMultipartUpload": {"DaysAfterInitiation": ABORT_MULTIPART_DAYS},
            }]},
        )
        print(f"  Old photo versions are removed after {NONCURRENT_VERSION_DAYS} days; "
              f"unfinished uploads after {ABORT_MULTIPART_DAYS}.")
    except ClientError as exc:
        print(f"  Could not set the clean-up rule on '{bucket}': {_error_code(exc)}. "
              "Old photo versions will be kept until you add a lifecycle rule in the S3 console.")


def _report_existing_bucket(s3, bucket: str) -> None:
    """Say how an existing bucket is set up, without changing anything."""
    try:
        block = s3.get_public_access_block(Bucket=bucket)["PublicAccessBlockConfiguration"]
        blocked = all(block.get(name) for name in _PUBLIC_ACCESS_BLOCK)
        public = "all public access is blocked" if blocked else "public access is NOT fully blocked"
    except ClientError as exc:
        code = _error_code(exc)
        public = ("no public access block is set" if code == "NoSuchPublicAccessBlockConfiguration"
                  else f"could not read the public access block ({code})")
        blocked = False
    try:
        status = s3.get_bucket_versioning(Bucket=bucket).get("Status") or "not enabled"
    except ClientError as exc:
        status = f"unknown ({_error_code(exc)})"
    print(f"  Existing bucket '{bucket}' was left as it is: {public}; versioning {status}.")
    if not blocked or status != "Enabled":
        print("  This script never changes an existing bucket. To follow the README, set it up by hand: "
              "S3 console > the bucket > Permissions (Block public access) and Properties (Versioning).")


def create_bucket() -> None:
    """Create the private photo bucket. An existing bucket is only inspected, never reconfigured."""
    s3 = get_client("s3")
    bucket = config.S3_BUCKET or input("S3_BUCKET not set. Enter bucket name: ").strip()
    if not bucket:
        print("No bucket name provided; aborting.")
        sys.exit(1)

    try:
        s3.head_bucket(Bucket=bucket)
    except ClientError as exc:
        code = _error_code(exc)
        if code not in _MISSING_BUCKET_CODES:
            # 403 (somebody else's bucket, or no permission), 301 (another region), ...: not "missing"
            print(f"  Cannot check S3 bucket '{bucket}' ({code}). It may belong to another account or region, "
                  "or your AWS user may lack permission. Nothing was created or changed.")
            sys.exit(1)
        kwargs = {"Bucket": bucket}
        if config.AWS_REGION != "us-east-1":
            kwargs["CreateBucketConfiguration"] = {"LocationConstraint": config.AWS_REGION}
        try:
            s3.create_bucket(**kwargs)
        except ClientError as create_exc:
            print(f"  Could not create S3 bucket '{bucket}': {_error_code(create_exc)}. Nothing was changed.")
            sys.exit(1)
        print(f"  Created S3 bucket '{bucket}' in {config.AWS_REGION}.")
        _harden_new_bucket(s3, bucket)
    else:
        print(f"  S3 bucket '{bucket}' already exists \u2014 skipping creation.")
        _report_existing_bucket(s3, bucket)
    print(
        "  Note: grant your AWS account/IAM user S3 + DynamoDB permissions for "
        "this bucket/table, or run under a least-privilege IAM role "
        "(see README 'AWS setup')."
    )


def get_client(service: str):
    return _session().client(service)


def get_resource(service: str):
    return _session().resource(service)


def _session():
    return boto3.session.Session(
        region_name=config.AWS_REGION,
        aws_access_key_id=config.AWS_ACCESS_KEY_ID,
        aws_secret_access_key=config.AWS_SECRET_ACCESS_KEY,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Create AWS resources for the app.")
    parser.add_argument("--table", action="store_true", help="Only create the customers table.")
    parser.add_argument("--menus", action="store_true", help="Only create the menus table.")
    parser.add_argument("--inquiries", action="store_true", help="Only create the inquiries table.")
    parser.add_argument("--auth", action="store_true", help="Only create the Users, Roles and UserRoles tables.")
    parser.add_argument("--content", action="store_true", help="Only create the website content table.")
    parser.add_argument("--bucket", action="store_true", help="Only create the S3 bucket.")
    args = parser.parse_args()

    if not (args.table or args.menus or args.inquiries or args.auth or args.content or args.bucket):
        create_table()
        create_menus_table()
        create_inquiries_table()
        create_auth_tables()
        create_content_table()
        create_bucket()
    else:
        if args.table:
            create_table()
        if args.menus:
            create_menus_table()
        if args.inquiries:
            create_inquiries_table()
        if args.auth:
            create_auth_tables()
        if args.content:
            create_content_table()
        if args.bucket:
            create_bucket()
