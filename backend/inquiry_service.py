"""Business logic: booking and quote enquiries in the DynamoDB Inquiries table.

Visitors can only create an enquiry. Reading, marking as handled and deleting are for
administrators, always inside their own tenant.
"""
import uuid
from datetime import datetime, timezone
from itertools import islice
from typing import Optional

from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import BotoCoreError, ClientError

import config
from database import AWSError, get_dynamodb, raise_aws_error
from models import InquiryCreate, InquiryOut


# The most enquiries one listing returns (the newest). The administrator's page shows a single list,
# so a tenant with more than this sees the latest ones; older ones stay stored and can be handled by
# deleting newer ones, or by reading the table directly.
MAX_LISTED_INQUIRIES = 1000


class InquiryNotFoundError(AWSError):
    """Raised when an enquiry id does not exist for the tenant."""


def _table():
    return get_dynamodb().Table(config.INQUIRIES_TABLE)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def _not_found(inquiry_id: str) -> InquiryNotFoundError:
    return InquiryNotFoundError(f"Enquiry '{inquiry_id}' not found.")


def _error_code(exc: Exception) -> str:
    return exc.response.get("Error", {}).get("Code", "") if isinstance(exc, ClientError) else ""


def _to_out(item: dict) -> InquiryOut:
    guests = item.get("guests")
    return InquiryOut(
        inquiry_id=item["inquiry_id"], tenant_id=item["tenant_id"], kind=item["kind"],
        name=item["name"], email=item["email"], phone=item["phone"],
        destination=item.get("destination"), service=item.get("service"),
        check_in=item.get("check_in"), check_out=item.get("check_out"),
        guests=int(guests) if guests is not None else None,  # DynamoDB hands numbers back as Decimal
        message=item.get("message"), status=item.get("status", "new"),
        created_at=item.get("created_at", ""), updated_at=item.get("updated_at", ""),
    )


def create_inquiry(tenant_id: str, data: InquiryCreate) -> str:
    """Store a new enquiry (status "new") and return its reference."""
    now = _now()
    item = {
        "tenant_id": tenant_id, "inquiry_id": uuid.uuid4().hex, "kind": data.kind,
        "name": data.name, "email": str(data.email).lower(), "phone": data.phone,
        "destination": data.destination, "service": data.service,
        "check_in": data.check_in.isoformat() if data.check_in else None,
        "check_out": data.check_out.isoformat() if data.check_out else None,
        "guests": data.guests, "message": data.message,
        "status": "new", "created_at": now, "updated_at": now,
    }
    item = {key: value for key, value in item.items() if value is not None}
    try:
        _table().put_item(Item=item, ConditionExpression=Attr("inquiry_id").not_exists())
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "enquiry create")
    return item["inquiry_id"]


def list_inquiries(tenant_id: str, status: Optional[str] = None) -> list[InquiryOut]:
    """The tenant's enquiries, newest first, at most ``MAX_LISTED_INQUIRIES`` of them.

    The table is sorted by enquiry id, not by time, so every page of the tenant's items is read and
    the newest are kept; only what is returned is bounded, not what is read.
    """
    try:
        items = _table().query(Key("tenant_id").eq(tenant_id), ConsistentRead=True)["Items"]
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "enquiry list")
    items.sort(key=lambda i: (i.get("created_at", ""), i["inquiry_id"]), reverse=True)
    wanted = (i for i in items if status is None or i.get("status", "new") == status)
    return [_to_out(i) for i in islice(wanted, MAX_LISTED_INQUIRIES)]


def set_status(tenant_id: str, inquiry_id: str, status: str) -> InquiryOut:
    """Mark an enquiry new or handled. Only the status and the update time change: an update in one
    step, so a change made at the same moment to anything else is not overwritten. The enquiry must
    already exist for this tenant; it is never created here."""
    key = {"tenant_id": tenant_id, "inquiry_id": inquiry_id}
    try:
        _table().update_item(
            Key=key,
            UpdateExpression="SET #status = :status, updated_at = :now",
            ConditionExpression="attribute_exists(inquiry_id)",
            ExpressionAttributeNames={"#status": "status"},
            ExpressionAttributeValues={":status": status, ":now": _now()},
        )
        item = _table().get_item(Key=key, ConsistentRead=True).get("Item")
    except (ClientError, BotoCoreError) as exc:
        if _error_code(exc) == "ConditionalCheckFailedException":
            raise _not_found(inquiry_id) from exc
        raise_aws_error(exc, "enquiry update")
    if not item:  # deleted between the two calls
        raise _not_found(inquiry_id)
    return _to_out(item)


def delete_inquiry(tenant_id: str, inquiry_id: str) -> None:
    try:
        _table().delete_item(Key={"tenant_id": tenant_id, "inquiry_id": inquiry_id},
                             ConditionExpression=Attr("inquiry_id").exists())
    except (ClientError, BotoCoreError) as exc:
        if _error_code(exc) == "ConditionalCheckFailedException":
            raise _not_found(inquiry_id) from exc
        raise_aws_error(exc, "enquiry delete")
