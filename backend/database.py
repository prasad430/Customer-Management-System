"""AWS client factory (DynamoDB + S3).

Credentials come from environment variables or the standard boto3 chain
(AWS_PROFILE, ~/.aws, instance profile). They are never hard-coded and never
exposed to the frontend.

The process builds one session and one low-level client per service, and every
worker thread shares them. This matters for speed: a new boto3 session reads
botocore's service files again, which costs a few hundred milliseconds, and the
server keeps discarding idle worker threads. Anything built per thread is
therefore built again after every quiet spell.

boto3 documents low-level clients as thread-safe. Sessions and resources are
not, so the session is only used under a lock and no resource is used at all.
"""
import logging
import threading

import boto3.session
from boto3.dynamodb.conditions import ConditionExpressionBuilder
from boto3.dynamodb.types import TypeDeserializer, TypeSerializer
from botocore.client import Config
from botocore.exceptions import BotoCoreError, ClientError

import config

logger = logging.getLogger(__name__)

_CLIENT_CONFIG = Config(
    connect_timeout=5,
    read_timeout=20,
    retries={"max_attempts": 3, "mode": "standard"},
    # The server runs blocking routes on up to 40 threads. With a smaller pool,
    # the extra connections would be opened and thrown away again.
    max_pool_connections=40,
)
# Amazon SES gets shorter waits than the other services: when it is down, a person waiting for a
# password-reset code is told so in about 20 seconds (two tries, each at most 3 + 8 seconds) rather than
# about 80 (four tries of 5 + 20). botocore's "max_attempts" counts the retries after the first try. A
# send that is tried twice carries the same code both times, so nothing is harmed by the repeat.
_SES_CONFIG = Config(
    connect_timeout=3,
    read_timeout=8,
    retries={"max_attempts": 1, "mode": "standard"},
    max_pool_connections=40,
)
_lock = threading.RLock()
_session = None
_dynamodb = None
_s3 = None
_ses = None

# neither keeps any state between calls
_serializer = TypeSerializer()
_deserializer = TypeDeserializer()


class AWSError(Exception):
    """Raised when an AWS operation fails so the API layer can respond cleanly."""


def _new_session() -> "boto3.session.Session":
    return boto3.session.Session(
        region_name=config.AWS_REGION,
        aws_access_key_id=config.AWS_ACCESS_KEY_ID,
        aws_secret_access_key=config.AWS_SECRET_ACCESS_KEY,
    )


def _shared_session() -> "boto3.session.Session":
    """The one session of this process. Call only while holding ``_lock``."""
    global _session
    if _session is None:
        _session = _new_session()
    return _session


# --- DynamoDB ---------------------------------------------------------

def _encode(values: dict) -> dict:
    return {key: _serializer.serialize(value) for key, value in values.items()}


def _decode(values: dict) -> dict:
    return {key: _deserializer.deserialize(value) for key, value in values.items()}


def _condition(condition) -> dict:
    """Request arguments for an optional ``Attr(...)`` condition.

    Each call has its own builder: it numbers placeholders as it goes, so
    sharing one between threads could mix up two conditions.
    """
    if condition is None:
        return {}
    built = ConditionExpressionBuilder().build_expression(condition)
    arguments = {
        "ConditionExpression": built.condition_expression,
        "ExpressionAttributeNames": built.attribute_name_placeholders,
    }
    if built.attribute_value_placeholders:  # DynamoDB rejects an empty map
        arguments["ExpressionAttributeValues"] = _encode(built.attribute_value_placeholders)
    return arguments


class Table:
    """The table operations this app uses, taking and returning plain Python values.

    Safe to use from several threads, unlike a boto3 ``Table`` resource.
    """

    def __init__(self, client, name: str):
        self._client = client
        self.name = name

    def get_item(self, Key: dict, ConsistentRead: bool = False) -> dict:
        response = self._client.get_item(
            TableName=self.name, Key=_encode(Key), ConsistentRead=ConsistentRead)
        if "Item" in response:
            response["Item"] = _decode(response["Item"])
        return response

    def put_item(self, Item: dict, ConditionExpression=None) -> dict:
        return self._client.put_item(
            TableName=self.name, Item=_encode(Item), **_condition(ConditionExpression))

    def delete_item(self, Key: dict, ConditionExpression=None, ReturnValues: str = "NONE") -> dict:
        response = self._client.delete_item(
            TableName=self.name, Key=_encode(Key), ReturnValues=ReturnValues,
            **_condition(ConditionExpression))
        if "Attributes" in response:
            response["Attributes"] = _decode(response["Attributes"])
        return response

    def update_item(self, Key: dict, UpdateExpression: str, ExpressionAttributeNames: dict = None,
                    ExpressionAttributeValues: dict = None, ConditionExpression: str = None,
                    ReturnValues: str = "NONE") -> dict:
        """One atomic change to an item (made if it is not there yet, unless a condition says otherwise).
        With ``ReturnValues="ALL_NEW"`` the item as it is afterwards comes back as ``Attributes``."""
        arguments = {"TableName": self.name, "Key": _encode(Key), "UpdateExpression": UpdateExpression,
                     "ReturnValues": ReturnValues}
        if ConditionExpression:
            arguments["ConditionExpression"] = ConditionExpression
        if ExpressionAttributeNames:
            arguments["ExpressionAttributeNames"] = ExpressionAttributeNames
        if ExpressionAttributeValues:
            arguments["ExpressionAttributeValues"] = _encode(ExpressionAttributeValues)
        response = self._client.update_item(**arguments)
        if "Attributes" in response:
            response["Attributes"] = _decode(response["Attributes"])
        return response

    def scan(self, Limit: int, ExclusiveStartKey: dict = None) -> dict:
        arguments = {"TableName": self.name, "Limit": Limit}
        if ExclusiveStartKey:
            arguments["ExclusiveStartKey"] = _encode(ExclusiveStartKey)
        response = self._client.scan(**arguments)
        response["Items"] = [_decode(item) for item in response.get("Items", [])]
        if "LastEvaluatedKey" in response:
            response["LastEvaluatedKey"] = _decode(response["LastEvaluatedKey"])
        return response


    def scan_all(self) -> list:
        """Every item of the table, following pages to the end (for small tables only)."""
        items: list = []
        start = None
        while True:
            response = self.scan(Limit=1000, ExclusiveStartKey=start)
            items += response["Items"]
            start = response.get("LastEvaluatedKey")
            if not start:
                return items

    def query(self, KeyConditionExpression, ConsistentRead: bool = False) -> dict:
        """All items matching a ``Key(...)`` condition, following pages to the end."""
        built = ConditionExpressionBuilder().build_expression(KeyConditionExpression, is_key_condition=True)
        arguments = {
            "TableName": self.name,
            "KeyConditionExpression": built.condition_expression,
            "ExpressionAttributeNames": built.attribute_name_placeholders,
            "ExpressionAttributeValues": _encode(built.attribute_value_placeholders),
            "ConsistentRead": ConsistentRead,
        }
        items: list = []
        while True:
            response = self._client.query(**arguments)
            items += [_decode(item) for item in response.get("Items", [])]
            if "LastEvaluatedKey" not in response:
                return {"Items": items}
            arguments["ExclusiveStartKey"] = response["LastEvaluatedKey"]


class DynamoDB:
    """The shared client, plus access to tables."""

    def __init__(self, client):
        self.client = client

    def Table(self, name: str) -> Table:  # noqa: N802 - same name as in boto3
        return Table(self.client, name)

    def create_all(self, table: str, key_name: str, items: list[dict]) -> None:
        """Write every item, or none: one transaction in which each must be new (``key_name`` unused).

        Raises the boto3 ``ClientError`` (TransactionCanceledException) when any key already exists.
        """
        self.client.transact_write_items(TransactItems=[
            {"Put": {"TableName": table, "Item": _encode(item),
                     "ConditionExpression": "attribute_not_exists(#k)",
                     "ExpressionAttributeNames": {"#k": key_name}}}
            for item in items])


def get_dynamodb() -> DynamoDB:
    """Return the shared DynamoDB access object."""
    global _dynamodb
    if _dynamodb is None:
        with _lock:
            if _dynamodb is None:
                _dynamodb = DynamoDB(_shared_session().client("dynamodb", config=_CLIENT_CONFIG))
    return _dynamodb


# --- S3 ---------------------------------------------------------------

def get_s3():
    """Return the shared S3 client, pinned to the regional endpoint.

    Pinning endpoint_url avoids the default *virtual-hosted* presigned-URL
    host (``bucket.s3.amazonaws.com``), which S3 rejects for regions other
    than us-east-1 with ``AuthorizationQueryParametersError``. Using the
    regional endpoint makes presigned URLs use the accepted path-style host.
    """
    global _s3
    if _s3 is None:
        with _lock:
            if _s3 is None:
                _s3 = _shared_session().client(
                    "s3",
                    endpoint_url=f"https://s3.{config.AWS_REGION}.amazonaws.com",
                    config=_CLIENT_CONFIG,
                )
    return _s3


# --- SES (email) ------------------------------------------------------

def get_ses():
    """Return the shared Amazon SES (v2) client, in ``SES_REGION``."""
    global _ses
    if _ses is None:
        with _lock:
            if _ses is None:
                _ses = _shared_session().client("sesv2", region_name=config.SES_REGION, config=_SES_CONFIG)
    return _ses


# --- lifecycle --------------------------------------------------------

def has_credentials() -> bool:
    """True when boto3 can find credentials from any of its sources."""
    try:
        with _lock:
            return _shared_session().get_credentials() is not None
    except BotoCoreError:
        return False


def warm_up() -> None:
    """Build the session and clients before the first request arrives.

    Makes no DynamoDB or S3 request. A configuration problem is logged and left
    for the first request to report, so the server still starts.
    """
    try:
        get_dynamodb()
        get_s3()
        has_credentials()
    except Exception:  # noqa: BLE001
        logger.warning("Could not prepare the AWS clients at startup.", exc_info=True)


def reset_clients() -> None:
    """Forget the cached session and clients (used by tests)."""
    global _session, _dynamodb, _s3, _ses
    with _lock:
        _session = _dynamodb = _s3 = _ses = None


def raise_aws_error(exc: Exception, context: str) -> None:
    """Re-raise a boto3 error as AWSError with a message safe to show users."""
    if isinstance(exc, ClientError):
        code = exc.response.get("Error", {}).get("Code", "")
        friendly = {
            "AccessDenied": "AWS access denied for this operation (check IAM permissions).",
            "AccessDeniedException": "AWS access denied for this operation (check IAM permissions).",
            "NoSuchKey": "Object not found in S3.",
            "NoSuchBucket": "S3 bucket does not exist.",
            "ResourceNotFoundException": "DynamoDB table not found. Run create_resources.py to create it.",
            "ValidationException": f"Invalid request to DynamoDB ({context}).",
            "ProvisionedThroughputExceededException": "DynamoDB is busy. Please try again.",
            "ThrottlingException": "AWS is busy. Please try again.",
        }
        message = friendly.get(code, f"AWS error during {context}: {code or 'unknown error'}")
    else:
        message = f"Could not reach AWS during {context}. Check your network and AWS credentials."
    raise AWSError(message) from exc
