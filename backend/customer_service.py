"""Business logic: customer CRUD over DynamoDB with S3 image lifecycle.

Ordering principle: a new S3 object is written *before* the DynamoDB record
that points at it, and an old object is removed only *after* the record stopped
pointing at it. When in doubt (for example the network dropped mid-write) a
photo is kept: a spare file is harmless, a record with a missing photo is not.

Single tenant by design: the Customers table is keyed by ``id`` alone (no tenant_id), so every
record here belongs to the site's one default tenant, and the routes that reach this module only
admit that tenant (see main.py). Giving the table a tenant key would change its primary key, which
DynamoDB cannot do in place: it would mean creating a new table and migrating the live customer
data, and ids chosen by users would then have to be unique per tenant. Until such a migration is
planned, do NOT add tenant-scoped access here without it; the menus, enquiries and accounts tables
(keyed by tenant_id) are the model to follow.
"""
import logging
import uuid
from typing import Optional

from boto3.dynamodb.conditions import Attr
from botocore.exceptions import BotoCoreError, ClientError

import config
import s3_service
from database import AWSError, get_dynamodb, raise_aws_error
from models import CustomerOut

logger = logging.getLogger(__name__)

_FIELDS = ("name", "email", "mobile", "image_key")
_UPDATE_ATTEMPTS = 3


class CustomerNotFoundError(AWSError):
    """Raised when a customer id does not exist in DynamoDB."""


class CustomerConflictError(AWSError):
    """Raised when a record keeps changing while we try to update it."""


def _table():
    return get_dynamodb().Table(config.DYNAMODB_TABLE)


def new_id() -> str:
    """Collision-resistant unique customer id (uuid4 hex)."""
    return uuid.uuid4().hex


def _to_item(record: dict) -> dict:
    """Serialize to a DynamoDB item, keeping any extra attributes already stored."""
    return {
        **record,
        "name": record.get("name", ""),
        "email": record.get("email", ""),
        "mobile": record.get("mobile", ""),
        "image_key": record.get("image_key") or "",
    }


def _to_out(record: dict) -> CustomerOut:
    """Attach a fresh presigned image URL (never returns a stored secret)."""
    image_key = record.get("image_key") or None
    image_url = s3_service.get_presigned_url(image_key) if image_key else None
    return CustomerOut(
        id=record["id"],
        name=record.get("name", ""),
        email=record.get("email", ""),
        mobile=record.get("mobile", ""),
        image_key=image_key,
        image_url=image_url,
    )


def _discard_image(key: Optional[str]) -> None:
    """Best-effort photo removal. A failure is logged, never raised."""
    if not key:
        return
    try:
        s3_service.delete_image(key)
    except AWSError as exc:
        logger.warning("Photo %s is still stored in S3 and needs manual cleanup: %s", key, exc)


def _store_image(data: bytes, content_type: str) -> str:
    key = s3_service.new_image_key(content_type)
    try:
        s3_service.upload_image(key, data, content_type)
    except AWSError:
        _discard_image(key)  # the upload may have landed before the check failed
        raise
    return key


def _write_outcome(item: dict, exc: Exception) -> str:
    """After a failed write, report "saved", "not_saved" or "unknown"."""
    if isinstance(exc, ClientError) and int(exc.response.get("ResponseMetadata", {}).get("HTTPStatusCode", 0)) < 500:
        return "not_saved"  # AWS answered and refused the write (a condition, a validation, throttling...)
    # A network failure, or an AWS server error (5xx): the write may or may not have been applied, so look.
    try:
        stored = _table().get_item(Key={"id": item["id"]}, ConsistentRead=True).get("Item")
    except (ClientError, BotoCoreError):
        return "unknown"
    return "saved" if stored == item else "not_saved"


def _error_code(exc: Exception) -> str:
    return exc.response.get("Error", {}).get("Code", "") if isinstance(exc, ClientError) else ""


def _fetch(id: str) -> dict:
    try:
        # consistent: after a write whose reply was lost, the re-read must see that write, not the old record
        record = _table().get_item(Key={"id": id}, ConsistentRead=True).get("Item")
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "customer get")
    if not record:
        raise CustomerNotFoundError(f"Customer '{id}' not found.")
    return record


# --- Create -----------------------------------------------------------

def _stored(id: str) -> Optional[dict]:
    try:
        return _table().get_item(Key={"id": id}, ConsistentRead=True).get("Item")
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "customer create")


def _exists(id: str) -> bool:
    return _stored(id) is not None


def _taken(id: str) -> CustomerConflictError:
    return CustomerConflictError(f"A customer with ID '{id}' already exists. Choose another ID.")


def create_customer(name: str, email: str, mobile: str,
                    image_data: Optional[bytes] = None,
                    content_type: Optional[str] = None,
                    customer_id: Optional[str] = None) -> CustomerOut:
    """Persist a new customer; upload the image first and roll back on failure.

    ``customer_id`` is an id chosen by the user. It never replaces an existing
    record. Without it a new unique id is generated.
    """
    record: dict = {"id": customer_id or new_id(), "name": name, "email": email,
                    "mobile": mobile, "image_key": ""}
    write: dict = {}
    if customer_id:
        if image_data and _exists(customer_id):
            raise _taken(customer_id)  # before uploading a photo nothing would use
        write["ConditionExpression"] = Attr("id").not_exists()
        # tells our own write apart from another record with the same details
        record["write_token"] = new_id()
    if image_data:
        record["image_key"] = _store_image(image_data, content_type)

    item = _to_item(record)
    try:
        _table().put_item(Item=item, **write)
    except (ClientError, BotoCoreError) as exc:
        if _error_code(exc) == "ConditionalCheckFailedException":
            # boto3 retries writes, so the record found may be the one we just made
            if _stored(customer_id) != item:
                _discard_image(item["image_key"])
                raise _taken(customer_id) from exc
        else:
            outcome = _write_outcome(item, exc)
            if outcome == "not_saved":
                _discard_image(item["image_key"])
            if outcome != "saved":
                raise_aws_error(exc, "customer create")
    return _to_out(item)


# --- Read -------------------------------------------------------------

def get_customer(id: str) -> CustomerOut:
    return _to_out(_fetch(id))


def list_customers(limit: int = 1000,
                   exclusive_start: Optional[dict] = None) -> tuple[list[CustomerOut], Optional[dict]]:
    """One page of customers. Returns (customers, next_exclusive_start_key).

    Pass the returned key as ``exclusive_start`` on the next call to fetch the
    following page; the key is ``None`` when the table is exhausted.
    """
    kwargs: dict[str, object] = {"Limit": limit}
    if exclusive_start:
        kwargs["ExclusiveStartKey"] = exclusive_start
    try:
        resp = _table().scan(**kwargs)
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "customer list")
    return [_to_out(i) for i in resp.get("Items", [])], resp.get("LastEvaluatedKey")


# --- Update -----------------------------------------------------------

def _unchanged_since(record: dict):
    """Condition: the record still exists and nobody edited it since we read it."""
    condition = Attr("id").exists()
    for field in _FIELDS:
        same = Attr(field).eq(record[field]) if field in record else Attr(field).not_exists()
        condition &= same
    return condition


def _save_changes(id: str, record: dict, changes: dict) -> tuple[dict, list[str]]:
    """Write ``changes`` over the latest record. Returns (saved item, photo keys it replaced).

    Retries when someone else edited the record in the meantime, and never
    re-creates a record that was deleted. Every photo key seen on the way is
    returned: when a write lands but its reply is lost, the retry finds our own
    new record, so the key read at the start is the only one that names the
    photo that was really replaced.
    """
    replaced: list[str] = []

    def remember(found: dict) -> None:
        key = found.get("image_key") or ""
        if key and key not in replaced:
            replaced.append(key)

    remember(record)
    for _ in range(_UPDATE_ATTEMPTS):
        item = _to_item({**record, **changes})
        try:
            _table().put_item(Item=item, ConditionExpression=_unchanged_since(record))
        except (ClientError, BotoCoreError) as exc:
            if _error_code(exc) == "ConditionalCheckFailedException":
                record = _fetch(id)  # raises CustomerNotFoundError if deleted
                remember(record)
                continue
            outcome = _write_outcome(item, exc)
            if outcome == "not_saved":
                _discard_image(changes.get("image_key"))
            if outcome != "saved":
                raise_aws_error(exc, "customer update")
        return item, replaced
    raise CustomerConflictError("This customer was changed by someone else. Please try again.")


def update_customer(id: str, *, name: Optional[str] = None,
                    email: Optional[str] = None, mobile: Optional[str] = None,
                    image_data: Optional[bytes] = None,
                    content_type: Optional[str] = None) -> CustomerOut:
    """Update text fields and/or replace the image.

    The new image is uploaded first; the old one is removed only after the
    record points at the new one.
    """
    record = _fetch(id)
    changes = {key: value for key, value in
               (("name", name), ("email", email), ("mobile", mobile)) if value is not None}
    new_key = _store_image(image_data, content_type) if image_data else None
    if new_key:
        changes["image_key"] = new_key

    try:
        item, replaced = _save_changes(id, record, changes)
    except (CustomerNotFoundError, CustomerConflictError):
        _discard_image(new_key)
        raise

    if new_key:
        for old_key in replaced:
            if old_key != new_key:
                _discard_image(old_key)
    return _to_out(item)


# --- Delete -----------------------------------------------------------

def delete_customer(id: str) -> None:
    """Remove the record, then its image (a failed image removal is only logged)."""
    try:
        resp = _table().delete_item(
            Key={"id": id},
            ConditionExpression=Attr("id").exists(),
            ReturnValues="ALL_OLD",
        )
    except (ClientError, BotoCoreError) as exc:
        if _error_code(exc) == "ConditionalCheckFailedException":
            raise CustomerNotFoundError(f"Customer '{id}' not found.") from exc
        raise_aws_error(exc, "customer delete")
    _discard_image(resp.get("Attributes", {}).get("image_key"))
