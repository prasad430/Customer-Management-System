"""Pydantic models for the customer, menu and sign-in APIs."""
import re
from datetime import date, timedelta
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

MAX_FIELD_LEN = 200
MAX_MOBILE_LEN = 20
# an id chosen by the user: safe in a URL path and easy to read back
_ID_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,64}")
# digits, spaces, brackets, dots and dashes, with an optional leading "+"
_MOBILE_PATTERN = re.compile(r"(\+|\(\+?)?[0-9 ().\-]+")


def check_mobile(value: str) -> str:
    """Return the trimmed mobile number, or raise ValueError."""
    value = value.strip()
    digits = sum(ch in "0123456789" for ch in value)
    if len(value) > MAX_MOBILE_LEN or not _MOBILE_PATTERN.fullmatch(value):
        raise ValueError("Mobile may contain only digits, spaces and + ( ) . - (20 characters at most).")
    if not 7 <= digits <= 15:
        raise ValueError("Mobile must contain 7-15 digits.")
    return value


def check_email_length(value: EmailStr) -> EmailStr:
    """The one email length rule, shared by creating and updating a customer."""
    if len(str(value)) > MAX_FIELD_LEN:
        raise ValueError("Email is too long.")
    return value


class CustomerBase(BaseModel):
    name: str
    email: EmailStr
    mobile: str

    @field_validator("name")
    @classmethod
    def name_valid(cls, v: str) -> str:
        v = v.strip()
        if not 1 <= len(v) <= MAX_FIELD_LEN:
            raise ValueError("Name must be 1-200 characters.")
        return v

    @field_validator("mobile")
    @classmethod
    def mobile_valid(cls, v: str) -> str:
        return check_mobile(v)

    @field_validator("email")
    @classmethod
    def email_valid(cls, v: EmailStr) -> EmailStr:
        return check_email_length(v)


class CustomerCreate(CustomerBase):
    """Payload for POST (name/email/mobile are required; id and image are optional)."""

    id: Optional[str] = None  # empty or absent: the server generates one

    @field_validator("id")
    @classmethod
    def id_valid(cls, v: Optional[str]) -> Optional[str]:
        v = (v or "").strip()
        if v and not _ID_PATTERN.fullmatch(v):
            raise ValueError("ID may contain only letters, digits, - and _ (64 characters at most).")
        return v or None


class CustomerUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[EmailStr] = None
    mobile: Optional[str] = None

    @field_validator("name")
    @classmethod
    def name_valid(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        v = v.strip()
        if not 1 <= len(v) <= MAX_FIELD_LEN:
            raise ValueError("Name must be 1-200 characters.")
        return v

    @field_validator("mobile")
    @classmethod
    def mobile_valid(cls, v: Optional[str]) -> Optional[str]:
        return None if v is None else check_mobile(v)

    @field_validator("email")
    @classmethod
    def email_valid(cls, v: Optional[EmailStr]) -> Optional[EmailStr]:
        return None if v is None else check_email_length(v)


class CustomerOut(BaseModel):
    """API response shape. image_url is a fresh presigned S3 URL, not a stored secret."""

    id: str
    name: str
    email: str
    mobile: str
    image_key: Optional[str]
    image_url: Optional[str]


# --------------------------------------------------------------- menus & sign-in

MenuStatus = Literal["active", "inactive"]
# How the website draws the item: plain link, dark pill button, or orange pill button.
MenuStyle = Literal["link", "primary", "accent"]

MAX_MENU_NAME_LEN = 60
MAX_MENU_URL_LEN = 500
MAX_DISPLAY_ORDER = 9999
# How many levels the navigation may have: a main menu is level 1, its submenu level 2. The data
# model (parent_menu_id) already allows more; raising this is all that a deeper menu needs here.
MAX_MENU_DEPTH = 2
_MENU_ID_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,64}")
# A route on this site ("/about-us") or a full web address. Nothing else is allowed, so
# a menu can never carry a "javascript:" link into the page.
_MENU_URL_PATTERN = re.compile(r"/(?!/)[^\s<>\"'\\]*|https?://[^\s<>\"'\\/]+[^\s<>\"'\\]*")


def check_menu_name(value: str) -> str:
    value = " ".join(value.split())  # trims and collapses runs of whitespace
    if not 1 <= len(value) <= MAX_MENU_NAME_LEN or not value.isprintable():
        raise ValueError(f"Menu name must be 1-{MAX_MENU_NAME_LEN} printable characters.")
    return value


def check_parent_id(value: Optional[str]) -> Optional[str]:
    """A parent's menu_id as sent by the admin page; empty means "no parent" (a main menu)."""
    if value is None:
        return None
    value = value.strip()
    if not value:
        return None
    if not _MENU_ID_PATTERN.fullmatch(value):
        raise ValueError("Parent menu is not valid.")
    return value


def check_menu_url(value: str) -> str:
    value = value.strip()
    if (len(value) > MAX_MENU_URL_LEN or not _MENU_URL_PATTERN.fullmatch(value)
            or not value.isprintable()):  # no zero-width or right-to-left marks to disguise an address
        raise ValueError(
            "Menu URL must be a route starting with '/' (for example /about-us) "
            "or a full http:// or https:// address."
        )
    return value


class MenuCreate(BaseModel):
    """Payload for POST /api/menus. Only name and URL are required."""

    model_config = ConfigDict(extra="forbid")

    menu_name: str
    menu_url: str
    parent_menu_id: Optional[str] = None  # none: a main menu; a menu_id: a submenu of that menu
    display_order: Optional[int] = Field(default=None, ge=0, le=MAX_DISPLAY_ORDER)  # none: last among its siblings
    status: MenuStatus = "active"
    style: MenuStyle = "link"

    @field_validator("menu_name")
    @classmethod
    def _name(cls, v: str) -> str:
        return check_menu_name(v)

    @field_validator("menu_url")
    @classmethod
    def _url(cls, v: str) -> str:
        return check_menu_url(v)

    @field_validator("parent_menu_id")
    @classmethod
    def _parent(cls, v: Optional[str]) -> Optional[str]:
        return check_parent_id(v)


class MenuUpdate(BaseModel):
    """Payload for PUT /api/menus/{id}. A missing field keeps its stored value.

    ``parent_menu_id`` is the one field where null means something: sent as null it makes the menu
    a main menu again. Left out, the parent stays as it is.
    """

    model_config = ConfigDict(extra="forbid")

    menu_name: Optional[str] = None
    menu_url: Optional[str] = None
    parent_menu_id: Optional[str] = None
    display_order: Optional[int] = Field(default=None, ge=0, le=MAX_DISPLAY_ORDER)
    status: Optional[MenuStatus] = None
    style: Optional[MenuStyle] = None

    @field_validator("menu_name")
    @classmethod
    def _name(cls, v: Optional[str]) -> Optional[str]:
        return None if v is None else check_menu_name(v)

    @field_validator("menu_url")
    @classmethod
    def _url(cls, v: Optional[str]) -> Optional[str]:
        return None if v is None else check_menu_url(v)

    @field_validator("parent_menu_id")
    @classmethod
    def _parent(cls, v: Optional[str]) -> Optional[str]:
        return check_parent_id(v)


class MenuOut(BaseModel):
    menu_id: str
    tenant_id: str
    parent_menu_id: Optional[str] = None
    menu_name: str
    menu_url: str
    display_order: int
    status: MenuStatus
    style: MenuStyle
    created_at: str
    updated_at: str


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(max_length=100)
    password: str = Field(max_length=1000)


class TokenOut(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int  # seconds
    username: str    # the administrator's username, or the account's username
    name: str = ""   # how to greet them (the username)
    role: str        # "admin" when the account holds the admin role, otherwise "user"
    roles: list[str] = []  # every role the account holds
    tenant_id: str


# --------------------------------------------------------------- accounts, roles (Register, Users)

MIN_PASSWORD_LENGTH = 12
MAX_PASSWORD_LEN = 128  # bounds the work one request can ask of the password hash
MIN_USERNAME_LEN = 3
MAX_USERNAME_LEN = 32
# letters, digits, dot, underscore and dash; no "@", so a username is never mistaken for an email
_USERNAME_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")
ROLE_ADMIN = "admin"
ROLE_USER = "user"
# (role_id, description): the roles every site has. A role's id is its name.
DEFAULT_ROLES = [
    (ROLE_ADMIN, "Administrator: manages menus, users, roles, enquiries and customers."),
    (ROLE_USER, "Regular user: can sign in and use the public website. No administrative access."),
]


def password_problem(password: str, *same_as: str) -> str:
    """Why this password is not acceptable, or "" when it is. ``same_as``: things it must not equal."""
    if len(password) < MIN_PASSWORD_LENGTH:
        return f"Use at least {MIN_PASSWORD_LENGTH} characters."
    if len(password) > MAX_PASSWORD_LEN:
        return f"Use {MAX_PASSWORD_LEN} characters or fewer."
    if len(set(password)) < 4 or password.strip().lower() in {s.strip().lower() for s in same_as if s}:
        return "Choose a password that is not your username or email and not a repeated character."
    return ""


class RegisterRequest(BaseModel):
    """What the Register form sends. The password is only ever hashed, never stored or returned."""

    model_config = ConfigDict(extra="forbid")

    username: str
    email: EmailStr
    password: str = Field(max_length=1000)  # the real limit is checked below, with a readable message
    website: Optional[str] = None  # a field people never see: only automated form fillers use it

    @field_validator("username")
    @classmethod
    def _username(cls, v: str) -> str:
        v = v.strip()
        if not MIN_USERNAME_LEN <= len(v) <= MAX_USERNAME_LEN or not _USERNAME_PATTERN.fullmatch(v):
            raise ValueError(
                f"Username must be {MIN_USERNAME_LEN}-{MAX_USERNAME_LEN} characters: letters, digits, "
                "dot, underscore or dash, starting with a letter or digit.")
        return v

    @field_validator("email")
    @classmethod
    def _email(cls, v: EmailStr) -> str:
        if len(str(v)) > MAX_FIELD_LEN:
            raise ValueError("Email is too long.")
        return str(v).lower()

    @model_validator(mode="after")
    def _password(self):
        if problem := password_problem(self.password, self.email, self.username):
            raise ValueError(problem)
        return self


class RegisterReceipt(BaseModel):
    """What the visitor gets back: no password or hash, only what they typed."""

    username: str
    email: str
    message: str


class RoleOut(BaseModel):
    role_id: str
    role_name: str
    description: str
    created_at: str


class UserOut(BaseModel):
    """An account as the administrator sees it. The password hash is never part of it."""

    user_id: str
    username: str
    email: str
    status: Literal["active", "disabled"]
    roles: list[str]  # role ids
    created_at: str
    updated_at: str


class StatusChange(BaseModel):
    """Activate or deactivate an account."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["active", "disabled"]


class RoleAssign(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role_id: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


# --------------------------------------------------------------- enquiries (Book Now / Request a Quote)

InquiryKind = Literal["booking", "quote"]
InquiryService = Literal["stay", "car", "tour"]
InquiryStatus = Literal["new", "handled"]

MAX_GUESTS = 50
MAX_ADVANCE_DAYS = 730   # no enquiry for a date more than two years away
MAX_STAY_DAYS = 365      # nor for a stay or period longer than a year
MAX_MESSAGE_LEN = 1000
MAX_SHORT_LEN = 100


def _clean_text(value: Optional[str], limit: int, label: str) -> Optional[str]:
    """Trim, collapse blanks, refuse control characters. Empty becomes None."""
    if value is None:
        return None
    value = value.strip()
    if not value:
        return None
    if len(value) > limit:
        raise ValueError(f"{label} must be {limit} characters or fewer.")
    if any(ord(ch) < 32 and ch not in "\n\t" for ch in value):
        raise ValueError(f"{label} contains characters that are not allowed.")
    return value


class InquiryCreate(BaseModel):
    """What the website's Book Now and Request a Quote forms send."""

    model_config = ConfigDict(extra="forbid")

    kind: InquiryKind
    name: str
    email: EmailStr
    phone: str
    destination: Optional[str] = None
    service: Optional[InquiryService] = None
    check_in: Optional[date] = None
    check_out: Optional[date] = None
    guests: Optional[int] = Field(default=None, ge=1, le=MAX_GUESTS)
    message: Optional[str] = None
    website: Optional[str] = None  # a field people never see: only automated form fillers use it

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = _clean_text(v, MAX_SHORT_LEN, "Name")
        if not v:
            raise ValueError("Enter your name.")
        return " ".join(v.split())

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str) -> str:
        return check_mobile(v)

    @field_validator("email")
    @classmethod
    def _email(cls, v: EmailStr) -> EmailStr:
        if len(str(v)) > MAX_FIELD_LEN:
            raise ValueError("Email is too long.")
        return v

    @field_validator("destination")
    @classmethod
    def _destination(cls, v: Optional[str]) -> Optional[str]:
        return _clean_text(v, MAX_SHORT_LEN, "Destination")

    @field_validator("message")
    @classmethod
    def _message(cls, v: Optional[str]) -> Optional[str]:
        return _clean_text(v, MAX_MESSAGE_LEN, "Message")

    @model_validator(mode="after")
    def _rules_for_each_kind(self):
        latest = date.today() + timedelta(days=MAX_ADVANCE_DAYS)
        for day in (self.check_in, self.check_out):
            if day and day > latest:
                raise ValueError("Choose dates within the next two years.")
        if self.check_in and self.check_out and (self.check_out - self.check_in).days > MAX_STAY_DAYS:
            raise ValueError("A stay or period can be at most one year long.")
        if self.kind == "booking":
            if not self.destination:
                raise ValueError("Say where you would like to stay.")
            if not (self.check_in and self.check_out):
                raise ValueError("Choose your check-in and check-out dates.")
            if self.check_in < date.today() - timedelta(days=1):  # a day of slack for time zones
                raise ValueError("The check-in date cannot be in the past.")
            if self.check_out <= self.check_in:
                raise ValueError("Check-out must be after check-in.")
            self.service = "stay"
        else:
            if not self.service:
                raise ValueError("Choose what you would like a quote for.")
            if not self.message or len(self.message) < 5:
                raise ValueError("Tell us a little about what you need.")
            if self.check_in and self.check_out and self.check_out < self.check_in:
                raise ValueError("The end date cannot be before the start date.")
        return self


class InquiryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: InquiryStatus


class InquiryOut(BaseModel):
    inquiry_id: str
    tenant_id: str
    kind: InquiryKind
    name: str
    email: str
    phone: str
    destination: Optional[str] = None
    service: Optional[InquiryService] = None
    check_in: Optional[str] = None
    check_out: Optional[str] = None
    guests: Optional[int] = None
    message: Optional[str] = None
    status: InquiryStatus
    created_at: str
    updated_at: str


class InquiryReceipt(BaseModel):
    """What the visitor gets back: no personal data is echoed."""

    reference: str
    message: str
