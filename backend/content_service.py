"""Business logic: the website's content and its picture library (DynamoDB + S3).

Everything lives in one table of its own (never with customers), keyed by (tenant_id, content_id),
so a tenant's content is one query and a tenant can never reach another tenant's rows. Two kinds of
item share it, told apart by ``item_type``:

  content   one block of a page. It holds the working copy (title, description, pictures, ...) and,
            once published, ``published``: a snapshot of those fields. Visitors only ever see the
            snapshot, so editing changes nothing on the website until it is published again.
            Visibility, order and deletion take effect at once.
            A block of type "item" is a listing (a location, car, tour or service) with its own page
            at ``custom_url`` or /locations/<slug> etc. With ``in_menu`` it also has a submenu in the
            navigation bar, which follows what is published.
  image     one picture of the library (key "image#<id>"): where it is in S3, its name and size.

Picture files are in the app's existing private bucket under ``site/<tenant>/``; blocks refer to them
by id, and pages get temporary signed addresses. A picture that any block still uses (working copy or
published) cannot be deleted.
"""
import logging
import re
import threading
import time
import unicodedata
import uuid
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import unquote

from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import BotoCoreError, ClientError

import config
import menu_service
import s3_service
from content_models import (
    LISTING_ATTRIBUTES, MAX_SLUG_LEN, SECTION_NAMES, ContentCreate, ContentImage, ContentOut, ContentUpdate,
    ImageOut, ImageUse, PublicBlock,
)
from database import AWSError, get_dynamodb, raise_aws_error
from models import MAX_MENU_NAME_LEN, MenuCreate, MenuUpdate

logger = logging.getLogger(__name__)

_CONTENT, _IMAGE = "content", "image"
_IMAGE_PREFIX = "image#"
# the editable fields kept beside the few common ones, under "content_data"
_DATA_DEFAULTS = {"body": "", "price": "", "details": [], "images": [], "background_image_id": "", "attributes": {}}
_COMMON = ("section_type", "title", "subtitle", "description", "button_text", "button_url", "slug", "custom_url")

_ITEM = "item"
# where a listing's page is when it has no address of its own: /<prefix>/<slug>
LISTING_PREFIXES = {"location": "locations", "car": "cars", "tour": "tours", "services": "services"}
# the addresses of the main menu under which a section's listings stand in the navigation bar
_SECTION_ROUTES = {"location": ("/location",), "car": ("/car",), "tour": ("/tour",), "services": ("/services", "/service")}
# pages of the website itself: a listing cannot take their address
_RESERVED = {"/", "/about-us", "/location", "/car", "/tour", "/services", "/service", "/book-now",
             "/request-a-quote", "/register", "/account", "/customers", "/admin"}


def route_of(url: str) -> str:
    """A website address as it is compared: no query, trailing slash, capitals or percent-encoding."""
    return unquote(re.split(r"[?#]", url)[0]).rstrip("/").lower() or "/"


def item_url(section: str, fields: dict) -> str:
    if fields.get("custom_url"):
        return fields["custom_url"]
    return f"/{LISTING_PREFIXES[section]}/{fields['slug']}" if section in LISTING_PREFIXES and fields.get("slug") else ""


class ContentNotFoundError(AWSError):
    """No such block for this tenant."""


class ImageNotFoundError(AWSError):
    """No such picture for this tenant."""


class ContentConflictError(AWSError):
    """The block or picture was changed by someone else meanwhile."""


class ImageInUseError(AWSError):
    """A picture that blocks still use cannot be deleted."""


class ContentInvalidError(AWSError):
    """The block refers to a page or picture that does not exist, or has nothing in it."""


def _table():
    return get_dynamodb().Table(config.CONTENT_TABLE)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def _code(exc: Exception) -> str:
    return exc.response.get("Error", {}).get("Code", "") if isinstance(exc, ClientError) else ""


def _items(tenant_id: str, prefix: str = "") -> list[dict]:
    condition = Key("tenant_id").eq(tenant_id)
    if prefix:
        condition = condition & Key("content_id").begins_with(prefix)
    try:
        return _table().query(condition, ConsistentRead=True)["Items"]
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "content list")


def _get(tenant_id: str, content_id: str) -> Optional[dict]:
    try:
        return _table().get_item(Key={"tenant_id": tenant_id, "content_id": content_id},
                                 ConsistentRead=True).get("Item")
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "content get")


def _block(tenant_id: str, content_id: str) -> dict:
    item = _get(tenant_id, content_id)
    if not item or item.get("item_type") != _CONTENT:
        raise ContentNotFoundError("Content not found.")
    return item


def _image(tenant_id: str, image_id: str) -> dict:
    item = _get(tenant_id, _IMAGE_PREFIX + image_id)
    if not item or item.get("item_type") != _IMAGE:
        raise ImageNotFoundError("Image not found.")
    return item


def _put(item: dict, *, before: Optional[dict] = None, what: str = "content save") -> None:
    """Store an item. A new one must be new; a changed one must still be as it was when read."""
    condition = (Attr("content_id").not_exists() if before is None
                 else Attr("updated_at").eq(before["updated_at"]))
    try:
        _table().put_item(Item=item, ConditionExpression=condition)
    except (ClientError, BotoCoreError) as exc:
        if _code(exc) == "ConditionalCheckFailedException":
            raise ContentConflictError("This was changed by someone else. Reload it and try again.") from exc
        raise_aws_error(exc, what)


def _remove(tenant_id: str, content_id: str, missing: AWSError) -> None:
    try:
        _table().delete_item(Key={"tenant_id": tenant_id, "content_id": content_id},
                             ConditionExpression=Attr("content_id").exists())
    except (ClientError, BotoCoreError) as exc:
        if _code(exc) == "ConditionalCheckFailedException":
            raise missing from exc
        raise_aws_error(exc, "content delete")


# ------------------------------------------------------------------ signed addresses

# A signed address is different every time it is made, so a page that refreshes its content would
# download every picture again. The same address is therefore handed out for a while.
_URL_REUSE_SECONDS = min(3600, config.PRESIGN_EXPIRY_SECONDS // 2)
_urls: dict[tuple[str, str], tuple[float, str]] = {}
_urls_lock = threading.Lock()


def _url(key: str) -> str:
    now = time.monotonic()
    cache_key = (config.S3_BUCKET or "", key)
    with _urls_lock:
        known = _urls.get(cache_key)
        if known and now - known[0] < _URL_REUSE_SECONDS:
            return known[1]
    url = s3_service.get_presigned_url(key)
    with _urls_lock:
        if len(_urls) > 2000:
            _urls.clear()
        _urls[cache_key] = (now, url)
    return url


# ------------------------------------------------------------------ reading blocks

def _data(fields: dict) -> dict:
    return {**_DATA_DEFAULTS, **(fields.get("content_data") or {})}


def _snapshot(item: dict) -> dict:
    """The fields that are published: everything the administrator writes into a block."""
    return {**{name: item.get(name, "") for name in _COMMON}, "content_data": _data(item),
            "in_menu": bool(item.get("in_menu", False))}


def _image_ids(fields: Optional[dict]) -> set[str]:
    if not fields:
        return set()
    data = _data(fields)
    ids = {ref["image_id"] for ref in data["images"]}
    if data["background_image_id"]:
        ids.add(data["background_image_id"])
    return ids


def _picture(images: dict[str, dict], image_id: str, caption: str = "") -> Optional[ContentImage]:
    record = images.get(image_id)
    if not record:  # gone from the table by hand: the page simply shows no picture there
        return None
    return ContentImage(image_id=image_id, url=_url(record["s3_key"]), caption=caption, alt=record.get("alt", ""))


def _view(item: dict, fields: dict, images: dict[str, dict]) -> dict:
    """``fields`` (the working copy or the published snapshot) of the block ``item``, ready to show."""
    data = _data(fields)
    shown = [_picture(images, ref["image_id"], ref.get("caption", "")) for ref in data["images"]]
    return {
        "content_id": item["content_id"], "section_name": item["section_name"],
        "page_key": item.get("page_key", ""), "display_order": int(item.get("display_order", 0)),
        **{name: fields.get(name, "") for name in _COMMON},
        "body": data["body"], "price": data["price"], "details": list(data["details"]),
        "images": [p for p in shown if p],
        "background_image": _picture(images, data["background_image_id"]) if data["background_image_id"] else None,
        "attributes": dict(data["attributes"]),
        "url": item_url(item["section_name"], fields) if fields.get("section_type") == _ITEM else "",
    }


def _out(item: dict, images: dict[str, dict]) -> ContentOut:
    published = item.get("published")
    return ContentOut(
        **_view(item, item, images),
        tenant_id=item["tenant_id"], background_image_id=_data(item)["background_image_id"],
        visible=bool(item.get("visible", True)), in_menu=bool(item.get("in_menu", False)),
        status="published" if published else "draft",
        # compared field by field, so a block published before a field existed does not look edited
        has_changes=bool(published) and _snapshot(published) != _snapshot(item),
        published_at=item.get("published_at", ""),
        created_at=item.get("created_at", ""), updated_at=item.get("updated_at", ""),
    )


def _order_key(item: dict):
    section = item.get("section_name", "")
    return (SECTION_NAMES.index(section) if section in SECTION_NAMES else len(SECTION_NAMES),
            item.get("page_key", ""), int(item.get("display_order", 0)), item.get("created_at", ""),
            item["content_id"])


def _split(tenant_id: str) -> tuple[list[dict], dict[str, dict]]:
    """The tenant's blocks in page order, and its pictures by id."""
    items = _items(tenant_id)
    blocks = sorted((i for i in items if i.get("item_type") == _CONTENT), key=_order_key)
    return blocks, {i["image_id"]: i for i in items if i.get("item_type") == _IMAGE}


def _pictures_of(tenant_id: str) -> dict[str, dict]:
    return {i["image_id"]: i for i in _items(tenant_id, _IMAGE_PREFIX)}


def _on_page(item: dict, section: Optional[str], page_key: Optional[str]) -> bool:
    return ((section is None or item["section_name"] == section)
            and (page_key is None or item.get("page_key", "") == page_key))


def list_content(tenant_id: str, section: Optional[str] = None, page_key: Optional[str] = None) -> list[ContentOut]:
    """Every block, as the administrator manages it."""
    blocks, images = _split(tenant_id)
    return [_out(i, images) for i in blocks if _on_page(i, section, page_key)]


def public_content(tenant_id: str, section: Optional[str] = None,
                   page_key: Optional[str] = None) -> list[PublicBlock]:
    """What visitors see: the published snapshot of every block that is published and not hidden."""
    blocks, images = _split(tenant_id)
    return [PublicBlock(**_view(i, i["published"], images)) for i in blocks
            if i.get("published") and i.get("visible", True) and _on_page(i, section, page_key)]


def preview_content(tenant_id: str, section: str, page_key: Optional[str] = None) -> list[PublicBlock]:
    """What visitors would see if everything on the page were published now: the working copies."""
    blocks, images = _split(tenant_id)
    return [PublicBlock(**_view(i, i, images)) for i in blocks
            if i.get("visible", True) and _on_page(i, section, page_key)]


def get_content(tenant_id: str, content_id: str) -> ContentOut:
    return _out(_block(tenant_id, content_id), _pictures_of(tenant_id))


def get_public_block(tenant_id: str, content_id: str) -> PublicBlock:
    item = _block(tenant_id, content_id)
    if not item.get("published") or not item.get("visible", True):
        raise ContentNotFoundError("Content not found.")  # a visitor cannot tell "draft" from "missing"
    return PublicBlock(**_view(item, item["published"], _pictures_of(tenant_id)))


# ------------------------------------------------------------------ writing blocks

def _check_page(tenant_id: str, section: str, page_key: str) -> None:
    if not page_key:
        return
    if section == "home":
        raise ContentInvalidError("The home page has no sub-pages.")
    try:
        menu_service.get_menu_item(tenant_id, page_key)
    except menu_service.MenuNotFoundError:
        raise ContentInvalidError("That page's menu does not exist.") from None


def _check_block(item: dict, images: dict[str, dict]) -> None:
    if _image_ids(item) - set(images):
        raise ContentInvalidError("One of the chosen images no longer exists. Choose it again.")
    data = _data(item)
    if not any([item.get("title"), item.get("subtitle"), item.get("description"), item.get("button_text"),
                data["body"], data["images"], data["background_image_id"], data["price"], data["details"]]):
        raise ContentInvalidError("Add a heading, some text or an image first.")


def _apply(item: dict, changes: dict) -> dict:
    """``item`` with the given editable fields changed."""
    item = {**item, **{k: v for k, v in changes.items() if k in _COMMON or k in ("display_order", "visible", "in_menu")}}
    item["content_data"] = {**_data(item), **{k: v for k, v in changes.items() if k in _DATA_DEFAULTS}}
    return item


# ------------------------------------------------------------------ listings

def _slugify(title: str) -> str:
    plain = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", plain).strip("-")[:MAX_SLUG_LEN - 4].strip("-") or "item"


def _versions(item: dict) -> list[dict]:
    """The working copy and the published one: both addresses of a listing are taken."""
    return [item] + ([item["published"]] if item.get("published") else [])


def _free_slug(item: dict, blocks: list[dict]) -> str:
    others = [b for b in blocks if b.get("section_type") == _ITEM and b["content_id"] != item["content_id"]]
    taken = {v.get("slug") for b in others if b["section_name"] == item["section_name"] for v in _versions(b)}
    base = slug = _slugify(item.get("title", ""))
    number = 2
    while slug in taken:
        slug, number = f"{base}-{number}", number + 1
    return slug


def _check_item(item: dict, blocks: list[dict]) -> None:
    section = item["section_name"]
    if section not in LISTING_PREFIXES or item.get("page_key"):
        raise ContentInvalidError("Listings belong to the main page of Location, Car, Tour or Services.")
    if not item.get("title"):
        raise ContentInvalidError("Enter the item's name.")
    extra = set(_data(item)["attributes"]) - set(LISTING_ATTRIBUTES[section])
    if extra:
        raise ContentInvalidError(f"This kind of item has no '{sorted(extra)[0]}' field.")
    others = [b for b in blocks if b.get("section_type") == _ITEM and b["content_id"] != item["content_id"]]
    if any(v.get("slug") == item["slug"] for b in others if b["section_name"] == section for v in _versions(b)):
        raise ContentInvalidError("Another item already uses that URL name (slug).")
    address = route_of(item_url(section, item))
    if address in _RESERVED or address.startswith("/admin/"):
        raise ContentInvalidError("That address belongs to a page of the website. Choose another.")
    if any(route_of(item_url(b["section_name"], v)) == address for b in others for v in _versions(b)):
        raise ContentInvalidError("Another item already has that address.")


def _linked_menu(tenant_id: str, item: dict) -> Optional[dict]:
    if not item.get("menu_id"):
        return None
    try:
        return menu_service.get_menu_item(tenant_id, item["menu_id"])
    except menu_service.MenuNotFoundError:
        return None


def _menu_place(tenant_id: str, section: str, url: str) -> tuple[Optional[dict], Optional[str]]:
    """(the menu already leading to ``url``, the main menu the section's submenus go under)."""
    menus = menu_service.list_menus(tenant_id)
    same = next((m for m in menus if route_of(m.menu_url) == route_of(url)), None)
    parent = next((m.menu_id for m in menus
                   if not m.parent_menu_id and route_of(m.menu_url) in _SECTION_ROUTES[section]), None)
    return (menu_service.get_menu_item(tenant_id, same.menu_id) if same else None), parent


def _sync_menu(tenant_id: str, item: dict) -> dict:
    """Make the navigation bar match what is published of a listing. Returns the item, with the id of
    its menu. Nothing is written when the menu already matches."""
    if item.get("section_type") != _ITEM:
        return item
    published = item.get("published")
    menu = _linked_menu(tenant_id, item)
    if not published or not published.get("in_menu"):
        if menu and menu.get("status") == "active":
            menu_service.update_menu(tenant_id, menu["menu_id"], MenuUpdate(status="inactive"))
        return item
    section = item["section_name"]
    url = item_url(section, published)
    name = published["title"][:MAX_MENU_NAME_LEN].strip()
    state = "active" if item.get("visible", True) else "inactive"
    if menu is None:
        menu, parent = _menu_place(tenant_id, section, url)
        if menu is None:
            if state == "inactive" or parent is None:
                return item
            made = menu_service.create_menu(tenant_id, MenuCreate(menu_name=name, menu_url=url, parent_menu_id=parent))
            menu = menu_service.get_menu_item(tenant_id, made.menu_id)
    wanted = {"menu_name": name, "menu_url": url, "status": state}
    changes = {key: value for key, value in wanted.items() if menu.get(key) != value}
    if changes:
        menu_service.update_menu(tenant_id, menu["menu_id"], MenuUpdate(**changes))
    if item.get("menu_id") != menu["menu_id"]:
        linked = {**item, "menu_id": menu["menu_id"]}
        _put(linked, before=item, what="content menu link")
        return linked
    return item


def lookup(tenant_id: str, path: str) -> PublicBlock:
    """The published listing whose page is at ``path``: its own address, or /<prefix>/<slug>."""
    wanted = route_of(path)
    blocks, images = _split(tenant_id)
    shown = [b for b in blocks
             if b.get("published") and b.get("visible", True) and b["published"].get("section_type") == _ITEM]
    for block in shown:
        if route_of(item_url(block["section_name"], block["published"])) == wanted:
            return PublicBlock(**_view(block, block["published"], images))
    for block in shown:
        if route_of(f"/{LISTING_PREFIXES[block['section_name']]}/{block['published']['slug']}") == wanted:
            return PublicBlock(**_view(block, block["published"], images))
    raise ContentNotFoundError("Content not found.")


# ------------------------------------------------------------------ creating and changing

def create_content(tenant_id: str, data: ContentCreate, extra: Optional[dict] = None) -> ContentOut:
    """A new draft. ``extra``: bookkeeping fields stored with it (used by seed_listings.py)."""
    _check_page(tenant_id, data.section_name, data.page_key)
    blocks, images = _split(tenant_id)
    changes = data.model_dump(exclude_none=True)
    if data.display_order is None:  # last on its page
        siblings = [int(i.get("display_order", 0)) for i in blocks if _on_page(i, data.section_name, data.page_key)]
        changes["display_order"] = min(max(siblings, default=-1) + 1, 9999)
    now = _now()
    base = {"tenant_id": tenant_id, "content_id": uuid.uuid4().hex, "item_type": _CONTENT,
            "section_name": data.section_name, "page_key": data.page_key, "visible": True,
            "title": "", "subtitle": "", "description": "", "button_text": "", "button_url": "",
            "created_at": now, "updated_at": now}
    item = {**_apply(base, changes), **(extra or {})}
    if item["section_type"] == _ITEM:
        item["slug"] = item.get("slug") or _free_slug(item, blocks)
        _check_item(item, blocks)
    else:
        item.pop("in_menu", None)
    _check_block(item, images)
    _put(item, what="content create")
    return _out(item, images)


def _change(tenant_id: str, content_id: str, edit) -> ContentOut:
    """Read a block, apply ``edit``, store it only if nobody stored one in between."""
    before = _block(tenant_id, content_id)
    images = _pictures_of(tenant_id)
    item = edit(dict(before), images)
    item["updated_at"] = _now()
    _put(item, before=before)
    return _out(item, images)


def _change_listed(tenant_id: str, content_id: str, edit) -> ContentOut:
    """A change visitors see (published, hidden, ...): a listing's menu follows it."""
    _change(tenant_id, content_id, edit)
    item = _sync_menu(tenant_id, _block(tenant_id, content_id))
    return _out(item, _pictures_of(tenant_id))


def update_content(tenant_id: str, content_id: str, data: ContentUpdate) -> ContentOut:
    def edit(item, images):
        was_item = item.get("section_type") == _ITEM
        item = _apply(item, data.model_dump(exclude_none=True))
        if (item.get("section_type") == _ITEM) != was_item:
            raise ContentInvalidError("A listing cannot be turned into a page block, or the other way round.")
        if was_item:
            blocks, _ = _split(tenant_id)
            item["slug"] = item.get("slug") or _free_slug(item, blocks)
            _check_item(item, blocks)
        _check_block(item, images)
        return item
    return _change(tenant_id, content_id, edit)


def set_visibility(tenant_id: str, content_id: str, visible: bool) -> ContentOut:
    return _change_listed(tenant_id, content_id, lambda item, _: {**item, "visible": visible})


def publish(tenant_id: str, content_id: str) -> ContentOut:
    def edit(item, images):
        _check_block(item, images)
        if item.get("section_type") == _ITEM:
            _check_item(item, _split(tenant_id)[0])
            if item.get("in_menu") and not _linked_menu(tenant_id, item):
                same, parent = _menu_place(tenant_id, item["section_name"], item_url(item["section_name"], item))
                if same is None and parent is None:
                    route = _SECTION_ROUTES[item["section_name"]][0]
                    raise ContentInvalidError(f"There is no {route} menu to put it under. Add that menu first, "
                                              "or untick 'Show in the navigation bar'.")
        return {**item, "published": _snapshot(item), "published_at": _now()}
    return _change_listed(tenant_id, content_id, edit)


def unpublish(tenant_id: str, content_id: str) -> ContentOut:
    def edit(item, _):
        item.pop("published", None)
        item.pop("published_at", None)
        return item
    return _change_listed(tenant_id, content_id, edit)


def publish_page(tenant_id: str, section: str, page_key: str) -> int:
    """Publish every block of a page that is new or edited (listings are published one by one).
    Returns how many were published."""
    waiting = [b for b in list_content(tenant_id, section, page_key)
               if b.section_type != _ITEM and (b.status == "draft" or b.has_changes)]
    for block in waiting:
        publish(tenant_id, block.content_id)
    return len(waiting)


def reorder(tenant_id: str, ids: list[str]) -> list[ContentOut]:
    """Put the blocks of one page (or the listings of one section) in the given order; every one of
    them must be named once."""
    blocks, _ = _split(tenant_id)
    by_id = {i["content_id"]: i for i in blocks}
    if len(set(ids)) != len(ids) or any(i not in by_id for i in ids):
        raise ContentNotFoundError("Content not found.")
    first = by_id[ids[0]]
    page = (first["section_name"], first.get("page_key", ""))
    listing = first.get("section_type") == _ITEM
    if {i["content_id"] for i in blocks
            if _on_page(i, *page) and (i.get("section_type") == _ITEM) == listing} != set(ids):
        raise ContentConflictError("The page changed meanwhile. Reload it and try again.")
    for order, content_id in enumerate(ids):
        before = by_id[content_id]
        if int(before.get("display_order", 0)) != order:
            _put({**before, "display_order": order, "updated_at": _now()}, before=before)
    return list_content(tenant_id, *page)


def delete_content(tenant_id: str, content_id: str, delete_images: bool = False) -> None:
    """Remove a block, published or not. A listing takes its menu entry, and what was written for
    that menu's page, with it. ``delete_images``: also delete its pictures that nothing else uses."""
    item = _block(tenant_id, content_id)
    _remove(tenant_id, content_id, ContentNotFoundError("Content not found."))
    pictures = _image_ids(item) | _image_ids(item.get("published"))
    menu = _linked_menu(tenant_id, item) if item.get("section_type") == _ITEM else None
    if menu:
        try:
            menu_service.delete_menu(tenant_id, menu["menu_id"])
        except (menu_service.MenuHasChildrenError, menu_service.MenuNotFoundError):
            logger.info("The menu %s of a deleted listing was left in place.", menu["menu_id"])
        else:
            for block in _split(tenant_id)[0]:
                if block.get("page_key") == menu["menu_id"]:
                    pictures |= _image_ids(block) | _image_ids(block.get("published"))
                    _remove(tenant_id, block["content_id"], ContentNotFoundError("Content not found."))
    if delete_images and pictures:
        used = _uses(_split(tenant_id)[0])
        for image_id in pictures - set(used):
            try:
                delete_image(tenant_id, image_id)
            except ImageNotFoundError:
                pass


# ------------------------------------------------------------------ the picture library

def _file_name(name: str) -> str:
    """The uploaded file's name, only as a label: no path, no odd characters."""
    name = re.split(r"[\\/]", name or "")[-1]
    return "".join(ch for ch in name if ch.isprintable()).strip()[:120] or "image"


def _uses(blocks: list[dict]) -> dict[str, list[ImageUse]]:
    used: dict[str, list[ImageUse]] = {}
    for item in blocks:
        for image_id in _image_ids(item) | _image_ids(item.get("published")):
            used.setdefault(image_id, []).append(ImageUse(
                content_id=item["content_id"], section_name=item["section_name"],
                page_key=item.get("page_key", ""), title=item.get("title", "")))
    return used


def _image_out(record: dict, used: dict) -> ImageOut:
    return ImageOut(
        image_id=record["image_id"], url=_url(record["s3_key"]), filename=record.get("filename", "image"),
        content_type=record["content_type"], size=int(record.get("size", 0)), alt=record.get("alt", ""),
        used_in=used.get(record["image_id"], []),
        created_at=record.get("created_at", ""), updated_at=record.get("updated_at", ""))


def list_images(tenant_id: str) -> list[ImageOut]:
    """The library, newest first, each picture with the blocks that use it."""
    blocks, images = _split(tenant_id)
    used = _uses(blocks)
    newest = sorted(images.values(), key=lambda r: (r.get("created_at", ""), r["image_id"]), reverse=True)
    return [_image_out(r, used) for r in newest]


def _store(tenant_id: str, data: bytes, content_type: str) -> str:
    key = s3_service.new_site_key(tenant_id, content_type)
    s3_service.upload_image(key, data, content_type)
    return key


def _discard(key: str) -> None:
    """Delete a file nothing refers to any more. A failure leaves a stray file, never a broken page."""
    try:
        s3_service.delete_image(key)
    except AWSError:
        logger.warning("Could not delete the unused image file %s from S3.", key, exc_info=True)


def create_image(tenant_id: str, data: bytes, content_type: str, filename: str, alt: str) -> ImageOut:
    key = _store(tenant_id, data, content_type)
    now = _now()
    image_id = uuid.uuid4().hex
    record = {"tenant_id": tenant_id, "content_id": _IMAGE_PREFIX + image_id, "item_type": _IMAGE,
              "image_id": image_id, "s3_key": key, "filename": _file_name(filename),
              "content_type": content_type, "size": len(data), "alt": alt,
              "created_at": now, "updated_at": now}
    try:
        _put(record, what="image save")
    except AWSError:
        _discard(key)  # nothing refers to it
        raise
    return _image_out(record, {})


def update_image(tenant_id: str, image_id: str, *, data: Optional[bytes] = None,
                 content_type: Optional[str] = None, filename: str = "", alt: Optional[str] = None) -> ImageOut:
    """Change the description, or replace the file itself. A replaced file changes everywhere the
    picture is used, published pages included; the old file is removed only after the new one is saved."""
    before = _image(tenant_id, image_id)
    record = {**before, "updated_at": _now()}
    if alt is not None:
        record["alt"] = alt
    if data is not None:
        record.update(s3_key=_store(tenant_id, data, content_type), content_type=content_type,
                      size=len(data), filename=_file_name(filename))
    try:
        _put(record, before=before, what="image save")
    except AWSError:
        if data is not None:
            _discard(record["s3_key"])
        raise
    if data is not None:
        _discard(before["s3_key"])
    blocks, _ = _split(tenant_id)
    return _image_out(record, _uses(blocks))


def delete_image(tenant_id: str, image_id: str) -> None:
    """Remove a picture nothing uses: from the library, then its file."""
    record = _image(tenant_id, image_id)
    blocks, _ = _split(tenant_id)
    used = _uses(blocks).get(image_id)
    if used:
        count = len(used)
        raise ImageInUseError(f"This image is used by {count} content block{'s' if count != 1 else ''}. "
                              "Remove it there (and publish) first.")
    _remove(tenant_id, record["content_id"], ImageNotFoundError("Image not found."))
    _discard(record["s3_key"])


def remove_seeded(tenant_id: str) -> int:
    """Take back the listings seed_listings.py made, without touching menus or pictures."""
    seeded = [b for b in _split(tenant_id)[0] if b.get("seeded")]
    for block in seeded:
        _remove(tenant_id, block["content_id"], ContentNotFoundError("Content not found."))
    return len(seeded)
