"""Business logic: accounts, roles and role assignments in DynamoDB.

Three tables (see create_resources.py):

  Users      key user_id.   One item per account: user_id, username, email, password_hash (a salted
             PBKDF2 hash, never the password), status, tenant_id, created_at, updated_at.
  Roles      key role_id.   role_id, role_name, description, created_at. A role's id is its name.
  UserRoles  key user_id + role_id.   user_role_id, user_id, role_id, assigned_at. The key itself
             means one account cannot hold one role twice, and all roles of an account are one query.

DynamoDB can only make a *key* unique, and a username or an email is not the key. So each account is
written together with two small "claim" items in the same table (key ``claim#email#<email>`` and
``claim#username#<name>``), in one transaction in which every item must be new. Two people can
therefore never both get the same email or username, even at the very same moment, and a sign-in by
email or username is a single read of the claim followed by a read of the account.
"""
import logging
import uuid
from datetime import datetime, timezone
from typing import Optional

from boto3.dynamodb.conditions import Attr, Key
from boto3.dynamodb.types import TypeDeserializer, TypeSerializer
from botocore.exceptions import BotoCoreError, ClientError

import auth
import config
from database import AWSError, get_dynamodb, raise_aws_error
from models import DEFAULT_ROLES, ROLE_ADMIN, ROLE_USER

logger = logging.getLogger(__name__)

_USER, _CLAIM = "user", "claim"
_serializer, _deserializer = TypeSerializer(), TypeDeserializer()  # keep no state between calls
_roles_ready = False
# what the account list shows (list_users): everything of an account except its password hash
_LISTED_FIELDS = ("user_id", "item_type", "tenant_id", "username", "email", "status", "created_at", "updated_at")


class UserExistsError(AWSError):
    """The email or username already belongs to an account."""


class UserNotFoundError(AWSError):
    """No account with this id."""


class RoleNotFoundError(AWSError):
    """No such role, or the account does not hold it."""


class RoleConflictError(AWSError):
    """The account already holds this role."""


class LastAdministratorError(AWSError):
    """Deactivating this account would leave no active administrator account."""


def _table(name: str):
    return get_dynamodb().Table(name)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def _code(exc: Exception) -> str:
    return exc.response.get("Error", {}).get("Code", "") if isinstance(exc, ClientError) else ""


def _claim(kind: str, value: str) -> str:
    return f"claim#{kind}#{value.strip().lower()}"


def _scan_where(table_name: str, expression: str, names: dict, values: dict, keep: tuple = ()) -> list[dict]:
    """The items of a table that match ``expression``, following pages to the end (small tables only).

    ``database.Table.scan_all`` cannot filter, and the Users table also holds one small item per signed-out
    token, failed-login name and rate-limited address. The filter and the list of attributes to ``keep``
    are applied by DynamoDB, so only the wanted items, without their password hashes, reach this
    process. (DynamoDB still reads the whole table to find them: a real fix is an index, which is a change
    of the live table and is not made here.)
    """
    # ConsistentRead: the last-administrator checks read what another request wrote a moment ago, and an
    # eventually consistent scan could still show the old state and let two administrators remove each other.
    arguments = {"TableName": table_name, "FilterExpression": expression, "ConsistentRead": True,
                 "ExpressionAttributeNames": dict(names),
                 "ExpressionAttributeValues": {k: _serializer.serialize(v) for k, v in values.items()}}
    if keep:
        arguments["ProjectionExpression"] = ", ".join(f"#k{i}" for i in range(len(keep)))
        arguments["ExpressionAttributeNames"].update({f"#k{i}": name for i, name in enumerate(keep)})
    items: list[dict] = []
    client = get_dynamodb().client
    while True:
        response = client.scan(**arguments)
        items += [{k: _deserializer.deserialize(v) for k, v in item.items()} for item in response.get("Items", [])]
        if "LastEvaluatedKey" not in response:
            return items
        arguments["ExclusiveStartKey"] = response["LastEvaluatedKey"]


def reset_cache() -> None:
    """Forget that the default roles were checked (used by tests, which start from empty tables)."""
    global _roles_ready
    _roles_ready = False


# ------------------------------------------------------------------ roles

def ensure_default_roles() -> None:
    """Create the admin and user roles if they are missing. Existing roles are never touched."""
    global _roles_ready
    if _roles_ready:
        return
    for role_id, description in DEFAULT_ROLES:
        item = {"role_id": role_id, "role_name": role_id, "description": description, "created_at": _now()}
        try:
            _table(config.ROLES_TABLE).put_item(Item=item, ConditionExpression=Attr("role_id").not_exists())
        except (ClientError, BotoCoreError) as exc:
            if _code(exc) != "ConditionalCheckFailedException":
                raise_aws_error(exc, "role setup")
    _roles_ready = True


def list_roles() -> list[dict]:
    ensure_default_roles()
    try:
        items = _table(config.ROLES_TABLE).scan_all()
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "role list")
    return sorted(items, key=lambda r: (r.get("role_name", ""), r["role_id"]))


def _get_role(role_id: str) -> Optional[dict]:
    try:
        return _table(config.ROLES_TABLE).get_item(Key={"role_id": role_id}, ConsistentRead=True).get("Item")
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "role get")


def roles_of(user_id: str) -> list[str]:
    """The ids of the roles this account holds."""
    try:
        items = _table(config.USER_ROLES_TABLE).query(Key("user_id").eq(user_id), ConsistentRead=True)["Items"]
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "role lookup")
    return sorted(i["role_id"] for i in items)


def _own_user(user_id: str, tenant_id: Optional[str]) -> dict:
    """The account, but only when it belongs to ``tenant_id`` (an administrator never reaches another tenant's)."""
    user = get_user(user_id)
    if not user or (tenant_id is not None and user.get("tenant_id") != tenant_id):
        raise UserNotFoundError(f"User '{user_id}' not found.")
    return user


def assign_role(user_id: str, role_id: str, tenant_id: Optional[str] = None) -> dict:
    """Give the account a role. Raises UserNotFoundError, RoleNotFoundError or RoleConflictError."""
    _own_user(user_id, tenant_id)
    ensure_default_roles()
    if not _get_role(role_id):
        raise RoleNotFoundError(f"Role '{role_id}' not found.")
    item = {"user_role_id": uuid.uuid4().hex, "user_id": user_id, "role_id": role_id, "assigned_at": _now()}
    try:
        _table(config.USER_ROLES_TABLE).put_item(Item=item, ConditionExpression=Attr("user_id").not_exists())
    except (ClientError, BotoCoreError) as exc:
        if _code(exc) == "ConditionalCheckFailedException":
            raise RoleConflictError("This user already has that role.") from exc
        raise_aws_error(exc, "role assignment")
    return item


def remove_role(user_id: str, role_id: str, tenant_id: Optional[str] = None) -> None:
    """Take a role away. Raises UserNotFoundError, or RoleNotFoundError if the account lacks it.

    Taking the admin role from an account while another administrator still stands is allowed, but two
    administrators doing it to each other at the same moment would each see the other still there and
    leave none. So after the removal the check is made again, and if no active administrator is left
    the role is given back and ``LastAdministratorError`` is raised. (Taking it from the only
    administrator when nobody else held it to begin with stays allowed, as before: the administrator
    of the environment is not an account and can always sign in to repair things.)
    """
    user = _own_user(user_id, tenant_id)
    guard = role_id == ROLE_ADMIN and _other_active_administrators(user_id, user.get("tenant_id", ""))
    try:
        removed = _table(config.USER_ROLES_TABLE).delete_item(
            Key={"user_id": user_id, "role_id": role_id}, ConditionExpression=Attr("user_id").exists(),
            ReturnValues="ALL_OLD")
    except (ClientError, BotoCoreError) as exc:
        if _code(exc) == "ConditionalCheckFailedException":
            raise RoleNotFoundError("This user does not have that role.") from exc
        raise_aws_error(exc, "role removal")
    if guard and not _other_active_administrators(user_id, user.get("tenant_id", "")):
        try:
            _table(config.USER_ROLES_TABLE).put_item(Item=removed["Attributes"])
        except (ClientError, BotoCoreError) as exc:
            raise_aws_error(exc, "role removal")
        raise LastAdministratorError("This is the last active administrator. Give another account the "
                                     "admin role first.")


# ------------------------------------------------------------------ accounts

def _taken(email: str, username: str) -> UserExistsError:
    """Which of the two was already in use (called after the transaction refused them)."""
    try:
        if _table(config.USERS_TABLE).get_item(Key={"user_id": _claim("email", email)},
                                               ConsistentRead=True).get("Item"):
            return UserExistsError("An account with this email already exists. Sign in instead.")
    except (ClientError, BotoCoreError):
        pass
    return UserExistsError("This username is taken. Choose another one.")


def create_user(username: str, email: str, password: str, tenant_id: str) -> dict:
    """Store a new account with the ``user`` role; return it without the password hash.

    Raises UserExistsError when the email or username is in use.
    """
    ensure_default_roles()
    email, name = email.strip().lower(), username.strip()
    now = _now()
    user_id = uuid.uuid4().hex
    account = {"user_id": user_id, "item_type": _USER, "tenant_id": tenant_id, "username": name,
               "email": email, "password_hash": auth.hash_password(password), "status": "active",
               "created_at": now, "updated_at": now}
    claims = [{"user_id": _claim("email", email), "item_type": _CLAIM, "owner": user_id},
              {"user_id": _claim("username", name), "item_type": _CLAIM, "owner": user_id}]
    try:
        get_dynamodb().create_all(config.USERS_TABLE, "user_id", [account, *claims])
    except (ClientError, BotoCoreError) as exc:
        if _code(exc) == "TransactionCanceledException":
            raise _taken(email, name) from exc
        raise_aws_error(exc, "account create")
    try:
        assign_role(user_id, ROLE_USER)
    except AWSError:
        # The account works as a regular user without the record, so do not fail the registration.
        logger.warning("Could not record the 'user' role for a new account.", exc_info=True)
    return {k: v for k, v in account.items() if k != "password_hash"}


def get_user(user_id: str) -> Optional[dict]:
    """The account (with its password hash), or None."""
    try:
        item = _table(config.USERS_TABLE).get_item(Key={"user_id": user_id}, ConsistentRead=True).get("Item")
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "account lookup")
    return item if item and item.get("item_type") == _USER else None


def find_by_identifier(identifier: str) -> Optional[dict]:
    """The account whose email (when the text has an "@") or username it is, or None."""
    identifier = identifier.strip()
    claim = _claim("email" if "@" in identifier else "username", identifier)
    try:
        found = _table(config.USERS_TABLE).get_item(Key={"user_id": claim}, ConsistentRead=True).get("Item")
    except (ClientError, BotoCoreError) as exc:
        if _code(exc) == "ResourceNotFoundException":
            # Accounts are not set up yet (no table): nobody has registered, so nobody matches.
            logger.warning("The Users table does not exist; run create_resources.py --auth.")
            return None
        raise_aws_error(exc, "account lookup")
    return get_user(found["owner"]) if found else None


def list_users(tenant_id: str) -> list[dict]:
    """The tenant's accounts, oldest first, each with its role ids and without the password hash."""
    try:
        everything = _scan_where(config.USERS_TABLE, "#type = :user AND #tenant = :tenant",
                                 {"#type": "item_type", "#tenant": "tenant_id"},
                                 {":user": _USER, ":tenant": tenant_id},
                                 keep=_LISTED_FIELDS)  # not the password hash, not the sign-in bookkeeping
        assignments = _table(config.USER_ROLES_TABLE).scan_all()
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "account list")
    held: dict[str, list[str]] = {}
    for a in assignments:
        held.setdefault(a["user_id"], []).append(a["role_id"])
    users = [u for u in everything if u.get("item_type") == _USER and u.get("tenant_id") == tenant_id]
    users.sort(key=lambda u: (u.get("created_at", ""), u["user_id"]))
    return [{**{k: v for k, v in u.items() if k != "password_hash"}, "roles": sorted(held.get(u["user_id"], []))}
            for u in users]


def live_account(user_id: str) -> Optional[tuple[dict, list[str]]]:
    """(the account, its role ids) right now, or None if it no longer exists.

    The account is what ``get_user`` returns, so a caller that needs more than ``live_access`` gives
    (the email, for example) reuses this read instead of making another.
    """
    user = get_user(user_id)
    if not user:
        return None
    return user, roles_of(user_id)


def live_access(user_id: str) -> Optional[tuple[str, list[str], int]]:
    """(status, role ids, sessions-valid-after) of the account right now, or None if it no longer exists.

    A signed token only says who someone was at sign-in. Authorization asks this instead, so taking
    away a role (or disabling an account) works at once, not when the token runs out. The last number
    is the time, in milliseconds, before which no token is accepted: it is set when the account is
    deactivated, so reactivating it later does not bring its old sessions back to life.
    """
    live = live_account(user_id)
    if live is None:
        return None
    user, roles = live
    return user.get("status", "active"), roles, int(user.get("tokens_valid_after", 0))


def _other_active_administrators(user_id: str, tenant_id: str) -> bool:
    """Is there an active account, other than this one, that holds the admin role?

    Only the admin assignments are read (DynamoDB filters them), not every role of every account.
    """
    try:
        held = _scan_where(config.USER_ROLES_TABLE, "#role = :admin", {"#role": "role_id"},
                           {":admin": ROLE_ADMIN}, keep=("user_id", "role_id"))
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "role lookup")
    for other in {a["user_id"] for a in held} - {user_id}:
        found = get_user(other)
        if found and found.get("tenant_id") == tenant_id and found.get("status", "active") == "active":
            return True
    return False


def set_status(user_id: str, status: str, tenant_id: Optional[str] = None) -> dict:
    """Activate (``active``) or deactivate (``disabled``) an account; returns the account.

    A deactivated account cannot sign in, its sessions stop working at once and stay dead after it is
    activated again. Raises UserNotFoundError, or LastAdministratorError when the account is the last
    active administrator account. (The administrator of the environment is not an account here.)
    """
    user = _own_user(user_id, tenant_id)
    if user.get("status", "active") == status:
        return user
    guard = status != "active" and ROLE_ADMIN in roles_of(user_id)
    if guard and not _other_active_administrators(user_id, user.get("tenant_id", "")):
        raise LastAdministratorError("This is the last active administrator. Give another account the "
                                     "admin role first.")
    now = _now()
    names = {"#s": "status", "#u": "updated_at"}
    values: dict = {":s": status, ":u": now, ":user": _USER}
    expression = "SET #s = :s, #u = :u"
    if status != "active":
        expression += ", tokens_valid_after = :after"
        values[":after"] = int(datetime.now(timezone.utc).timestamp() * 1000)
    _write_status(user_id, expression, names, values)
    if guard and not _other_active_administrators(user_id, user.get("tenant_id", "")):
        # Two administrators deactivating each other at the same moment each saw the other still active.
        _undo_status(user_id, user)
        raise LastAdministratorError("This is the last active administrator. Give another account the "
                                     "admin role first.")
    return {**user, "status": status, "updated_at": now}


def _write_status(user_id: str, expression: str, names: dict, values: dict) -> None:
    try:
        _table(config.USERS_TABLE).update_item(
            Key={"user_id": user_id}, UpdateExpression=expression, ExpressionAttributeNames=names,
            ExpressionAttributeValues=values,
            ConditionExpression="attribute_exists(user_id) AND item_type = :user")
    except (ClientError, BotoCoreError) as exc:
        if _code(exc) == "ConditionalCheckFailedException":
            raise UserNotFoundError(f"User '{user_id}' not found.") from exc
        raise_aws_error(exc, "account status")


def _undo_status(user_id: str, before: dict) -> None:
    """Put the status, the time of the change and the sessions' cut-off back as they were in ``before``."""
    names = {"#s": "status", "#u": "updated_at", "#a": "tokens_valid_after"}
    values: dict = {":s": before.get("status", "active"), ":u": before.get("updated_at", ""), ":user": _USER}
    expression = "SET #s = :s, #u = :u"
    if "tokens_valid_after" in before:
        expression += ", #a = :a"
        values[":a"] = before["tokens_valid_after"]
    else:
        expression += " REMOVE #a"
    _write_status(user_id, expression, names, values)
