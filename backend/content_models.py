"""Pydantic models of the website content (CMS) API."""
import re
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

from models import MAX_DISPLAY_ORDER, MAX_MENU_NAME_LEN, _MENU_ID_PATTERN, check_menu_url

# The pages of the public website whose content an administrator manages.
SECTION_NAMES = ("home", "about", "location", "car", "tour", "services", "book", "quote")
SectionName = Literal["home", "about", "location", "car", "tour", "services", "book", "quote"]
# hero: the heading area of a page; text: text with pictures; banner: a promotion over a picture;
# card: one featured property, package or service (cards next to each other form a grid);
# item: a listing (a location, car, tour or service) with its own details page.
BlockType = Literal["hero", "text", "banner", "card", "item"]

# The sections that hold listings, and the extra facts a listing of each one can have.
LISTING_ATTRIBUTES = {
    "location": ("address", "city", "kind"),
    "car": ("category", "seats", "availability"),
    "tour": ("destination", "duration"),
    "services": (),
}
_ALL_ATTRIBUTES = {name for names in LISTING_ATTRIBUTES.values() for name in names}
_SLUG_PATTERN = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
MAX_SLUG_LEN = 80

MAX_TITLE_LEN = 150
MAX_SUBTITLE_LEN = 250
MAX_DESCRIPTION_LEN = 2000
MAX_BODY_LEN = 20000
MAX_PRICE_LEN = 60
MAX_DETAILS = 30
MAX_BLOCK_IMAGES = 20
MAX_CAPTION_LEN = 200


def _text(value: str, limit: int, label: str, *, lines: bool = False) -> str:
    """Trim, refuse control characters and over-long text. ``lines``: line breaks are kept."""
    value = value.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not lines:
        value = " ".join(value.split())
    if len(value) > limit:
        raise ValueError(f"{label} must be {limit} characters or fewer.")
    if any(ord(ch) < 32 and ch not in "\n\t" for ch in value):
        raise ValueError(f"{label} contains characters that are not allowed.")
    return value


def _id_or_empty(value: str, label: str) -> str:
    value = value.strip()
    if value and not _MENU_ID_PATTERN.fullmatch(value):
        raise ValueError(f"{label} is not valid.")
    return value


class ImageRef(BaseModel):
    """A picture of the library used in a block, with the caption shown under it there."""

    model_config = ConfigDict(extra="forbid")

    image_id: str
    caption: str = ""

    @field_validator("image_id")
    @classmethod
    def _image_id(cls, v: str) -> str:
        if not _MENU_ID_PATTERN.fullmatch(v):
            raise ValueError("Image is not valid.")
        return v

    @field_validator("caption")
    @classmethod
    def _caption(cls, v: str) -> str:
        return _text(v, MAX_CAPTION_LEN, "Caption")


class ContentUpdate(BaseModel):
    """Payload for PUT /api/content/{id}. A field left out (or null) keeps its value."""

    model_config = ConfigDict(extra="forbid")

    section_type: Optional[BlockType] = None
    title: Optional[str] = None
    subtitle: Optional[str] = None
    description: Optional[str] = None
    body: Optional[str] = None
    button_text: Optional[str] = None
    button_url: Optional[str] = None
    price: Optional[str] = None
    details: Optional[list[str]] = None
    images: Optional[list[ImageRef]] = None
    background_image_id: Optional[str] = None
    display_order: Optional[int] = Field(default=None, ge=0, le=MAX_DISPLAY_ORDER)
    visible: Optional[bool] = None
    # listings only
    slug: Optional[str] = None
    custom_url: Optional[str] = None
    attributes: Optional[dict[str, str]] = None
    in_menu: Optional[bool] = None

    @field_validator("slug")
    @classmethod
    def _slug(cls, v):
        if v is None:
            return None
        v = v.strip().lower()
        if v and (len(v) > MAX_SLUG_LEN or not _SLUG_PATTERN.fullmatch(v)):
            raise ValueError(f"Use lower-case letters, digits and single hyphens, {MAX_SLUG_LEN} at most.")
        return v

    @field_validator("custom_url")
    @classmethod
    def _custom_url(cls, v):
        if v is None:
            return None
        return check_menu_url(v) if v.strip() else ""

    @field_validator("attributes")
    @classmethod
    def _attributes(cls, v):
        if v is None:
            return None
        if set(v) - _ALL_ATTRIBUTES:
            raise ValueError("Unknown detail field.")
        found = {name: _text(value, MAX_CAPTION_LEN, name.capitalize()) for name, value in v.items()}
        seats = found.get("seats", "")
        if seats and not (seats.isdigit() and 1 <= int(seats) <= 100):
            raise ValueError("Seating capacity must be a whole number from 1 to 100.")
        if found.get("kind", "") not in ("", "stay", "attraction"):
            raise ValueError("Type must be 'stay' or 'attraction'.")
        if found.get("availability", "") not in ("", "available", "unavailable"):
            raise ValueError("Availability must be 'available' or 'unavailable'.")
        return {name: value for name, value in found.items() if value}

    @field_validator("title")
    @classmethod
    def _title(cls, v):
        return None if v is None else _text(v, MAX_TITLE_LEN, "Heading")

    @field_validator("subtitle")
    @classmethod
    def _subtitle(cls, v):
        return None if v is None else _text(v, MAX_SUBTITLE_LEN, "Subheading")

    @field_validator("description")
    @classmethod
    def _description(cls, v):
        return None if v is None else _text(v, MAX_DESCRIPTION_LEN, "Description", lines=True)

    @field_validator("body")
    @classmethod
    def _body(cls, v):
        return None if v is None else _text(v, MAX_BODY_LEN, "Text", lines=True)

    @field_validator("button_text")
    @classmethod
    def _button_text(cls, v):
        return None if v is None else _text(v, MAX_MENU_NAME_LEN, "Button label")

    @field_validator("button_url")
    @classmethod
    def _button_url(cls, v):
        if v is None:
            return None
        return check_menu_url(v) if v.strip() else ""  # the same addresses a menu may have

    @field_validator("price")
    @classmethod
    def _price(cls, v):
        return None if v is None else _text(v, MAX_PRICE_LEN, "Price")

    @field_validator("details")
    @classmethod
    def _details(cls, v):
        if v is None:
            return None
        lines = [line for line in (_text(item, MAX_CAPTION_LEN, "Each detail") for item in v) if line]
        if len(lines) > MAX_DETAILS:
            raise ValueError(f"At most {MAX_DETAILS} details.")
        return lines

    @field_validator("images")
    @classmethod
    def _images(cls, v):
        if v is not None and len(v) > MAX_BLOCK_IMAGES:
            raise ValueError(f"At most {MAX_BLOCK_IMAGES} images in one block.")
        return v

    @field_validator("background_image_id")
    @classmethod
    def _background(cls, v):
        return None if v is None else _id_or_empty(v, "Background image")


class ContentCreate(ContentUpdate):
    """Payload for POST /api/content. A new block is a draft until it is published."""

    section_name: SectionName
    page_key: str = ""  # "": the section's main page; a menu_id: that menu's own page
    section_type: BlockType = "text"
    visible: bool = True

    @field_validator("page_key")
    @classmethod
    def _page_key(cls, v: str) -> str:
        return _id_or_empty(v, "Page")


class ContentVisibility(BaseModel):
    model_config = ConfigDict(extra="forbid")

    visible: bool


class ContentOrder(BaseModel):
    """Every block of one page, in the order wanted."""

    model_config = ConfigDict(extra="forbid")

    ids: list[str] = Field(min_length=1, max_length=200)


class PagePublish(BaseModel):
    model_config = ConfigDict(extra="forbid")

    section_name: SectionName
    page_key: str = ""


class ContentImage(BaseModel):
    """A picture as a page shows it: a temporary signed address, never the bucket or the object key."""

    image_id: str
    url: str
    caption: str = ""
    alt: str = ""


class PublicBlock(BaseModel):
    """A block as the website draws it."""

    content_id: str
    section_name: str
    page_key: str
    section_type: str
    display_order: int
    title: str = ""
    subtitle: str = ""
    description: str = ""
    body: str = ""
    button_text: str = ""
    button_url: str = ""
    price: str = ""
    details: list[str] = []
    images: list[ContentImage] = []
    background_image: Optional[ContentImage] = None
    slug: str = ""
    custom_url: str = ""
    attributes: dict[str, str] = {}
    url: str = ""  # a listing's own page: custom_url, or /locations/<slug> and so on


class ContentOut(PublicBlock):
    """A block as the administrator manages it: the working copy, and how it compares with the live one."""

    tenant_id: str
    background_image_id: str = ""
    visible: bool
    in_menu: bool = False
    status: Literal["draft", "published"]
    has_changes: bool  # published, and edited since
    published_at: str = ""
    created_at: str
    updated_at: str


class ImageUse(BaseModel):
    content_id: str
    section_name: str
    page_key: str
    title: str


class ImageOut(BaseModel):
    image_id: str
    url: str
    filename: str
    content_type: str
    size: int
    alt: str
    used_in: list[ImageUse] = []
    created_at: str
    updated_at: str
