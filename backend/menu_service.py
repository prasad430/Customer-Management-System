"""Business logic: navigation-menu CRUD over the DynamoDB Menus table, with submenus.

Every menu belongs to a tenant. The table's key is (tenant_id, menu_id), so reading one
tenant's menus is a single query and a tenant can never touch another tenant's rows.

A menu may name another menu of the same tenant as its parent (``parent_menu_id``; none for a main
menu). One query returns the tenant's whole tree, and the parent/child grouping is done here, so no
extra index (which would mean changing the live table) is needed. The rules that keep the tree sound:
a parent must exist in the same tenant, a menu can never sit under itself or under one of its own
submenus (no cycles), and the tree is at most ``MAX_MENU_DEPTH`` levels deep. A menu that has
submenus is only deleted together with them, on request. A menu is public only while it and every
menu above it are active.
"""
import logging
import uuid
from datetime import datetime, timezone
from typing import Optional

from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import BotoCoreError, ClientError

import config
from database import AWSError, _condition, _encode, get_dynamodb, raise_aws_error
from models import MAX_MENU_DEPTH, MenuCreate, MenuOut, MenuUpdate

logger = logging.getLogger(__name__)

ORDER_STEP = 1


class MenuNotFoundError(AWSError):
    """Raised when a menu id does not exist for the tenant."""


class MenuParentError(AWSError):
    """Raised when a menu would get a parent that does not exist, or that breaks the tree's rules."""


class MenuConflictError(AWSError):
    """Raised when a menu was changed by someone else between reading it and saving the change."""


class MenuHasChildrenError(AWSError):
    """Raised when a menu with submenus is deleted without asking to delete those too."""


def _table():
    return get_dynamodb().Table(config.MENUS_TABLE)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def _to_out(item: dict) -> MenuOut:
    return MenuOut(
        menu_id=item["menu_id"],
        tenant_id=item["tenant_id"],
        parent_menu_id=_parent_of(item),
        menu_name=item["menu_name"],
        menu_url=item["menu_url"],
        display_order=int(item.get("display_order", 0)),  # DynamoDB hands numbers back as Decimal
        status=item.get("status", "inactive"),
        style=item.get("style", "link"),
        created_at=item.get("created_at", ""),
        updated_at=item.get("updated_at", ""),
    )


def _parent_of(item: dict) -> Optional[str]:
    return item.get("parent_menu_id") or None  # menus made before submenus existed have no such field


def _sort_key(item: dict):
    return (int(item.get("display_order", 0)), item.get("created_at", ""), item["menu_id"])


def _not_found(menu_id: str) -> MenuNotFoundError:
    return MenuNotFoundError(f"Menu '{menu_id}' not found.")


def _error_code(exc: Exception) -> str:
    return exc.response.get("Error", {}).get("Code", "") if isinstance(exc, ClientError) else ""


def _items(tenant_id: str) -> list[dict]:
    try:
        items = _table().query(Key("tenant_id").eq(tenant_id), ConsistentRead=True)["Items"]
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "menu list")
    return sorted(items, key=_sort_key)


# --- The tree ---------------------------------------------------------

def _ancestors(by_id: dict, item: dict) -> list[dict]:
    """The menus above ``item``, nearest first. Stops at a missing parent and never loops."""
    chain, seen = [], {item["menu_id"]}
    parent = by_id.get(_parent_of(item) or "")
    while parent and parent["menu_id"] not in seen:
        chain.append(parent)
        seen.add(parent["menu_id"])
        parent = by_id.get(_parent_of(parent) or "")
    return chain


def _children(items: list[dict], menu_id: str) -> list[dict]:
    return [i for i in items if _parent_of(i) == menu_id]


def _descendants(items: list[dict], menu_id: str) -> list[dict]:
    """Every menu below ``menu_id``, the deepest last. Each menu is listed once, even in a damaged,
    looping tree, and ``menu_id`` itself is never among them."""
    found, seen, level = [], {menu_id}, _children(items, menu_id)
    while level:
        level = [c for c in level if c["menu_id"] not in seen]
        seen.update(c["menu_id"] for c in level)
        found += level
        level = [c for parent in level for c in _children(items, parent["menu_id"])]
    return found


def _height(items: list[dict], menu_id: str) -> int:
    """Levels in the menu's own tree: 1 for a menu without submenus.

    Counted level by level with a record of the menus already met, so a tree that has somehow been
    stored with a loop ends the count instead of recursing until the server fails with a 500."""
    seen, level, height = {menu_id}, [menu_id], 0
    while level:
        height += 1
        level = [c["menu_id"] for parent in level for c in _children(items, parent) if c["menu_id"] not in seen]
        seen.update(level)
    return height


def _in_tree_order(items: list[dict]) -> list[dict]:
    """Main menus in order, each followed by its submenus in order (and theirs), and so on.

    Walks with its own stack and a record of what it has listed, so a looping or very deep tree
    cannot overflow it. A menu that the walk never reaches (it sits in a loop, so it has no way up to
    a main menu) is listed last as if it were a main menu, so an administrator can still see and fix it."""
    by_parent: dict[Optional[str], list[dict]] = {}
    ids = {i["menu_id"] for i in items}
    for item in items:  # `items` is already in display order
        parent = _parent_of(item)
        by_parent.setdefault(parent if parent in ids else None, []).append(item)  # a lost parent: show as main
    ordered: list[dict] = []
    listed: set[str] = set()

    def walk(first: list[dict]) -> None:
        stack = [iter(first)]
        while stack:
            item = next(stack[-1], None)
            if item is None:
                stack.pop()
            elif item["menu_id"] not in listed:
                listed.add(item["menu_id"])
                ordered.append(item)
                stack.append(iter(by_parent.get(item["menu_id"], [])))

    walk(by_parent.get(None, []))
    for item in items:
        if item["menu_id"] not in listed:
            walk([item])
    return ordered


def _is_public(by_id: dict, item: dict) -> bool:
    """A menu is public only while it and every menu above it are active, and the chain is complete."""
    if item.get("status") != "active":
        return False
    parent = _parent_of(item)
    if parent is not None and parent not in by_id:
        return False  # its parent is gone: hidden, never shown as a main menu by accident
    chain = _ancestors(by_id, item)
    top = chain[-1] if chain else item
    if _parent_of(top) in by_id:
        return False  # the chain stops because it loops back on itself, not because it reaches a main menu
    return all(a.get("status") == "active" for a in chain)


def _check_parent(items: list[dict], menu_id: Optional[str], parent_id: Optional[str]) -> None:
    """Refuse a parent that would make the tree unsound. ``menu_id`` is None for a menu being created."""
    if parent_id is None:
        return
    by_id = {i["menu_id"]: i for i in items}
    parent = by_id.get(parent_id)
    if parent is None:
        raise MenuParentError("The parent menu does not exist.")
    if menu_id is not None:
        if parent_id == menu_id:
            raise MenuParentError("A menu cannot be its own parent.")
        if any(a["menu_id"] == menu_id for a in _ancestors(by_id, parent)):
            raise MenuParentError("A menu cannot be moved under one of its own submenus.")
    own_height = _height(items, menu_id) if menu_id is not None else 1
    if len(_ancestors(by_id, parent)) + 1 + own_height > MAX_MENU_DEPTH:
        raise MenuParentError(f"Menus can be at most {MAX_MENU_DEPTH} levels deep: choose a main menu as the parent.")


# --- Read -------------------------------------------------------------

def list_menus(tenant_id: str, *, active_only: bool = False) -> list[MenuOut]:
    """The tenant's menus as a tree in display order (each main menu followed by its submenus);
    ``active_only`` is what visitors see."""
    items = _items(tenant_id)
    by_id = {i["menu_id"]: i for i in items}
    return [_to_out(i) for i in _in_tree_order(items) if not active_only or _is_public(by_id, i)]


def get_menu_item(tenant_id: str, menu_id: str) -> dict:
    try:
        item = _table().get_item(Key={"tenant_id": tenant_id, "menu_id": menu_id},
                                 ConsistentRead=True).get("Item")
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "menu get")
    if not item:
        raise _not_found(menu_id)
    return item


def get_menu(tenant_id: str, menu_id: str, *, active_only: bool = False) -> MenuOut:
    item = get_menu_item(tenant_id, menu_id)
    if active_only:
        by_id = {i["menu_id"]: i for i in _items(tenant_id)}
        if not _is_public(by_id, item):
            raise _not_found(menu_id)  # a visitor cannot tell "inactive" from "missing"
    return _to_out(item)


# --- Create -----------------------------------------------------------

def create_menu(tenant_id: str, data: MenuCreate) -> MenuOut:
    items = _items(tenant_id)
    _check_parent(items, None, data.parent_menu_id)
    order = data.display_order
    if order is None:  # last place among its siblings
        siblings = _children(items, data.parent_menu_id) if data.parent_menu_id else [i for i in items if not _parent_of(i)]
        order = max((int(i.get("display_order", 0)) for i in siblings), default=-ORDER_STEP) + ORDER_STEP
    now = _now()
    item = {
        "tenant_id": tenant_id,
        "menu_id": uuid.uuid4().hex,
        "parent_menu_id": data.parent_menu_id,
        "menu_name": data.menu_name,
        "menu_url": data.menu_url,
        "display_order": order,
        "status": data.status,
        "style": data.style,
        "created_at": now,
        "updated_at": now,
    }
    try:
        _table().put_item(Item=item, ConditionExpression=Attr("menu_id").not_exists())
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "menu create")
    return _to_out(item)


# --- Update -----------------------------------------------------------

def _unchanged_since_read(item: dict):
    """Condition: the stored menu is still the one that was read (its ``updated_at`` is the same).
    Menus made before ``updated_at`` was written have none, and must still be updatable."""
    if "updated_at" in item:
        return Attr("updated_at").eq(item["updated_at"])
    return Attr("updated_at").not_exists()


def update_menu(tenant_id: str, menu_id: str, data: MenuUpdate) -> MenuOut:
    """Change the given fields; never re-creates a menu that was deleted meanwhile.

    The change is saved only if nobody saved one in between (``updated_at`` is still what was read).
    Without that, two administrators editing the same menu silently overwrote each other, and two moves
    that were each fine alone could together put menus under one another in a loop. A menu changed
    meanwhile raises ``MenuConflictError`` (409): read it again and repeat the change.
    """
    current = get_menu_item(tenant_id, menu_id)
    changes = data.model_dump(exclude_none=True)
    new_parent = parent_item = None
    if "parent_menu_id" in data.model_fields_set:  # sent, even as null: move it (null: back to a main menu)
        items = _items(tenant_id)
        _check_parent(items, menu_id, data.parent_menu_id)
        changes["parent_menu_id"] = new_parent = data.parent_menu_id
        parent_item = next((i for i in items if i["menu_id"] == new_parent), None)
    item = {**current, **changes, "updated_at": _now()}
    try:
        if new_parent and new_parent != _parent_of(current):
            _save_move(tenant_id, current, item, parent_item)
        else:
            _table().put_item(Item=item, ConditionExpression=Attr("menu_id").exists() & _unchanged_since_read(current))
    except (ClientError, BotoCoreError) as exc:
        if _error_code(exc) in ("ConditionalCheckFailedException", "TransactionCanceledException"):
            get_menu_item(tenant_id, menu_id)  # gone meanwhile: not found
            raise MenuConflictError("This menu was changed by someone else. Reload it and try again.") from exc
        raise_aws_error(exc, "menu update")
    return _to_out(item)


def _save_move(tenant_id: str, current: dict, item: dict, parent_item: dict) -> None:
    """Save a menu under a new parent only if that parent is also still as it was when the move was
    checked (one transaction), so the parent cannot have been moved or removed in the meantime.

    Only the parent is guarded, not its own ancestors. That is enough while ``MAX_MENU_DEPTH`` is 2,
    because a parent is then always a main menu and has no ancestors. If the limit is ever raised, this
    must also check every ancestor of the parent, or two moves could still form a loop at the same time.
    (A save that keeps the same parent is conditional on the menu only: a parent deleted at that very
    moment leaves a menu that visitors cannot see and the administrator sees as a main menu.)"""
    key = {"tenant_id": tenant_id, "menu_id": parent_item["menu_id"]}
    get_dynamodb().client.transact_write_items(TransactItems=[
        {"ConditionCheck": {"TableName": config.MENUS_TABLE, "Key": _encode(key),
                            **_condition(Attr("menu_id").exists() & _unchanged_since_read(parent_item))}},
        {"Put": {"TableName": config.MENUS_TABLE, "Item": _encode(item),
                 **_condition(Attr("menu_id").exists() & _unchanged_since_read(current))}},
    ])


# --- Delete -----------------------------------------------------------

def _delete_item(tenant_id: str, menu_id: str) -> None:
    try:
        _table().delete_item(Key={"tenant_id": tenant_id, "menu_id": menu_id},
                             ConditionExpression=Attr("menu_id").exists())
    except (ClientError, BotoCoreError) as exc:
        if _error_code(exc) == "ConditionalCheckFailedException":
            raise _not_found(menu_id) from exc
        raise_aws_error(exc, "menu delete")


def delete_menu(tenant_id: str, menu_id: str, *, cascade: bool = False) -> int:
    """Delete a menu. One that has submenus needs ``cascade``, and then goes with all of them,
    the deepest first so that a failure half way never leaves a submenu without its parent.
    Returns how many menus were deleted."""
    items = _items(tenant_id)  # only this tenant's menus: another tenant's or a missing menu is not found
    if not any(i["menu_id"] == menu_id for i in items):
        raise _not_found(menu_id)
    below = _descendants(items, menu_id)
    if below and not cascade:
        count = len(below)
        raise MenuHasChildrenError(
            f"This menu has {count} submenu{'s' if count != 1 else ''}. Delete them together with it, or move or delete them first.")
    for child in reversed(below):
        _delete_item(tenant_id, child["menu_id"])
    _delete_item(tenant_id, menu_id)
    return len(below) + 1
