"""FastAPI application: customer REST API over DynamoDB + S3, and website menus.

Endpoints (administrator only, unless marked public; /customers: administrators of the default tenant only):
  POST   /customers        create (multipart: fields + optional image)
  GET    /customers        list all
  GET    /customers/{id}   one customer
  PUT    /customers/{id}   update fields / replace image
  DELETE /customers/{id}   remove record + S3 image
  GET    /health           public: liveness only. Administrator of the default tenant: also the settings

  POST   /api/auth/register public: make an account (username, email, password); it gets the user role
  POST   /api/auth/login   public: sign-in by username or email (or the administrator's username) -> token
  POST   /api/auth/password-reset/request|verify|confirm   public: Forgot Password (see reset_api.py)
  POST   /api/auth/logout  revokes the token (anybody signed in)
  GET    /api/auth/me      who the token belongs to, with roles (anybody signed in)

  GET    /api/users                           accounts of the tenant, with roles   (administrator)
  GET    /api/roles                           the roles                             (administrator)
  POST   /api/users/{user_id}/roles           give an account a role                (administrator)
  DELETE /api/users/{user_id}/roles/{role_id} take a role away                      (administrator)
  PUT    /api/users/{user_id}/status          activate or deactivate an account     (administrator)

  GET    /api/menus        visitors: active menus (a submenu only while its parents are active), as a
                           tree in order: each main menu followed by its submenus. Administrators: all
  GET    /api/menus/{id}   one menu (visitors: only if public)
  POST   /api/menus        create, optionally under a parent_menu_id   (administrator)
  PUT    /api/menus/{id}   update, including moving to another parent  (administrator)
  DELETE /api/menus/{id}   delete; ?cascade=true to delete submenus too (administrator)

  /api/content, /api/images   the website's content and pictures (see content_api.py)

  POST   /api/inquiries    public: a Book Now or Request a Quote form
  GET    /api/inquiries    list        (administrator)
  PUT    /api/inquiries/{id}   mark handled / new   (administrator)
  DELETE /api/inquiries/{id}   delete  (administrator)

Only requests from this computer are served: see access.py. Everything except what is marked
public needs an administrator's token: see auth.py. A visitor's token opens none of it.

Routes that talk to AWS are plain ``def`` functions, so FastAPI runs them in a
worker thread and one slow upload does not stall other requests.
"""
import base64
import json
import logging
from contextlib import asynccontextmanager
from typing import Optional

from botocore.exceptions import BotoCoreError
from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import ValidationError

import auth
import config
import content_service
import customer_service
import inquiry_service
import menu_service
import reset_service
import user_service
from access import LocalOnly, rate_limit_key
from content_api import build_router as build_content_router
from reset_api import router as reset_router
from database import AWSError, get_dynamodb, has_credentials, warm_up
from models import (
    CustomerCreate,
    CustomerOut,
    CustomerUpdate,
    InquiryCreate,
    InquiryOut,
    InquiryReceipt,
    InquiryUpdate,
    LoginRequest,
    MenuCreate,
    MenuOut,
    MenuUpdate,
    RegisterReceipt,
    RegisterRequest,
    RoleAssign,
    RoleOut,
    StatusChange,
    TokenOut,
    UserOut,
    _ID_PATTERN as _CUSTOMER_ID_PATTERN,
    _MENU_ID_PATTERN as _PATH_ID_PATTERN,
)
from ratelimit import StoredRateLimit
from security_headers import SecurityHeaders

logger = logging.getLogger(__name__)

# room for the text fields and multipart boundaries around the image
_FORM_OVERHEAD_BYTES = 64 * 1024


@asynccontextmanager
async def lifespan(_: FastAPI):
    warm_up()  # so the first request does not pay for building the AWS clients
    yield


app = FastAPI(
    lifespan=lifespan,
    title="Customer Management API",
    version="1.1.0",
    description="CRUD for customers with S3 image storage, plus admin-managed website menus.",
)


def _size_message() -> str:
    return f"Image exceeds the {config.MAX_IMAGE_SIZE_BYTES // (1024 * 1024)} MB limit."


class LimitBodySize:
    """Reject oversized requests before anything parses or stores them."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] not in ("POST", "PUT", "PATCH"):
            return await self.inner(scope, receive, send)

        limit = config.MAX_IMAGE_SIZE_BYTES + _FORM_OVERHEAD_BYTES
        too_large = JSONResponse({"detail": _size_message()}, status_code=413)
        declared = dict(scope["headers"]).get(b"content-length", b"")
        if declared.isdigit() and int(declared) > limit:
            return await too_large(scope, receive, send)

        messages, size = [], 0
        while True:  # chunked uploads carry no length, so count as they arrive
            message = await receive()
            messages.append(message)
            size += len(message.get("body", b""))
            if size > limit:
                return await too_large(scope, receive, send)
            if not message.get("more_body"):
                break

        async def replay():
            return messages.pop(0) if messages else await receive()

        return await self.inner(scope, replay, send)


# the last middleware added is the outermost, so CORS headers reach the 413 too
app.add_middleware(LimitBodySize)
app.add_middleware(LocalOnly)  # outside the above: strangers are refused before any reading
app.add_middleware(SecurityHeaders)
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.FRONTEND_ORIGINS,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
    expose_headers=["X-Total-Count"],
)


# ------------------------------------------------------------------ errors


@app.exception_handler(AWSError)
async def aws_error_handler(_: Request, exc: AWSError) -> JSONResponse:
    """AWS failures -> 502 (backend up, cloud call failed), as JSON the UI can show."""
    if isinstance(exc, (content_service.ContentNotFoundError, content_service.ImageNotFoundError)):
        return JSONResponse({"detail": str(exc)}, status_code=404)
    if isinstance(exc, (content_service.ContentConflictError, content_service.ImageInUseError)):
        return JSONResponse({"detail": str(exc)}, status_code=409)
    if isinstance(exc, content_service.ContentInvalidError):
        return JSONResponse({"detail": str(exc)}, status_code=422)
    if isinstance(exc, (customer_service.CustomerNotFoundError, menu_service.MenuNotFoundError,
                        inquiry_service.InquiryNotFoundError, user_service.UserNotFoundError,
                        user_service.RoleNotFoundError)):
        return JSONResponse({"detail": str(exc)}, status_code=404)
    if isinstance(exc, (customer_service.CustomerConflictError, user_service.UserExistsError,
                        user_service.RoleConflictError, menu_service.MenuHasChildrenError,
                        user_service.LastAdministratorError, menu_service.MenuConflictError)):
        return JSONResponse({"detail": str(exc)}, status_code=409)
    if isinstance(exc, menu_service.MenuParentError):
        return JSONResponse({"detail": str(exc)}, status_code=422)
    if isinstance(exc, reset_service.ResetNotSetUpError):
        return JSONResponse({"detail": str(exc)}, status_code=503)
    logger.error("AWS request failed: %s", exc, exc_info=exc)
    return JSONResponse({"detail": str(exc)}, status_code=502)


@app.exception_handler(BotoCoreError)
async def boto_error_handler(_: Request, exc: BotoCoreError) -> JSONResponse:
    """Safety net for any AWS error not converted by the service layer."""
    logger.error("AWS request failed", exc_info=exc)
    return JSONResponse({"detail": "Could not reach AWS. Please try again."}, status_code=502)


# ------------------------------------------------------------------ validation

# Magic-byte signatures for the allowed image types, used to confirm the
# uploaded file is actually the image type its Content-Type claims to be.
_MAGIC_BYTES = {
    "image/jpeg": (b"\xff\xd8\xff",),
    "image/png": (b"\x89PNG\r\n\x1a\n",),
    "image/gif": (b"GIF87a", b"GIF89a"),
    "image/webp": (b"RIFF",),
}


def _verify_image_magic(data: bytes, content_type: Optional[str]) -> None:
    """Reject files whose bytes don't match their declared image type.

    Closes the spoofed-Content-Type gap (a text/binary file uploaded as
    'image/png'); a genuine image still passes.
    """
    if not data:
        raise HTTPException(status_code=415, detail="Empty image file.")
    signatures = _MAGIC_BYTES.get(content_type or "")
    if signatures is None:
        return  # type already rejected by _validate_image (allow-list)
    # RIFF also wraps WAV and AVI files; a WebP names itself at byte 8
    wrong_riff = content_type == "image/webp" and data[8:12] != b"WEBP"
    if not data.startswith(signatures) or wrong_riff:
        raise HTTPException(
            status_code=415,
            detail="File contents do not match the declared image type.",
        )


def _validate_image(data: bytes, content_type: Optional[str]) -> None:
    """Reject unsupported types and oversized uploads before touching AWS."""
    if content_type not in config.ALLOWED_IMAGE_CONTENT_TYPES:
        raise HTTPException(
            status_code=415,
            detail=(
                f"Unsupported image type '{content_type or 'unknown'}'. "
                f"Allowed: {', '.join(sorted(config.ALLOWED_IMAGE_CONTENT_TYPES))}."
            ),
        )
    if len(data) > config.MAX_IMAGE_SIZE_BYTES:
        raise HTTPException(status_code=413, detail=_size_message())


def _read_image(image: Optional[UploadFile]) -> tuple[Optional[bytes], Optional[str]]:
    """Read and check an uploaded image. Returns (None, None) when there is none."""
    if image is None or not image.file:
        return None, None
    content_type = image.content_type or ""
    data = image.file.read(config.MAX_IMAGE_SIZE_BYTES + 1)  # never more than needed
    _validate_image(data, content_type)
    _verify_image_magic(data, content_type)
    return data, content_type


def _clean_validation_errors(exc: ValidationError) -> list[dict]:
    """JSON-safe error detail: Pydantic's .errors() can embed exception
    objects in `ctx`, which FastAPI cannot serialize (would 500)."""
    return [
        {"loc": list(e["loc"]), "msg": e["msg"], "type": e["type"]}
        for e in exc.errors()
    ]


def _validate_fields(name: str, email: str, mobile: str,
                     customer_id: Optional[str]) -> tuple[str, str, str, Optional[str]]:
    """Run the shared Pydantic model so error shapes match across endpoints."""
    try:
        m = CustomerCreate(name=name, email=email, mobile=mobile, id=customer_id)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=_clean_validation_errors(exc))
    return m.name.strip(), str(m.email).strip().lower(), m.mobile.strip(), m.id


def _encode_token(key: Optional[dict]) -> Optional[str]:
    return base64.urlsafe_b64encode(json.dumps(key).encode()).decode() if key else None


def _decode_token(token: Optional[str]) -> Optional[dict]:
    if not token:
        return None
    try:
        key = json.loads(base64.urlsafe_b64decode(token.encode()).decode())
    except Exception:
        key = None
    if not (isinstance(key, dict) and set(key) == {"id"} and isinstance(key["id"], str) and key["id"]):
        raise HTTPException(status_code=400, detail="Invalid next_token.")
    return key


# ------------------------------------------------------------------ health


@app.get("/health")
def health(admin: Optional[auth.Account] = Depends(auth.optional_admin)) -> dict:
    """Anyone may ask whether the API and DynamoDB are up, and gets nothing more than that.

    The settings (region, table names, bucket name) and the name of an AWS error are infrastructure
    details, so they go only to an administrator of the default tenant, the one who runs this
    installation. An administrator of another tenant, a regular user and a visitor get the short answer.
    """
    owner = admin is not None and admin.tenant_id == config.DEFAULT_TENANT_ID
    result: dict[str, object] = {"status": "ok"}
    if owner:
        result["config"] = config.settings_summary()
    if not has_credentials():
        result["dynamodb"] = "no-credentials"
        return result
    try:
        get_dynamodb().client.describe_table(TableName=config.DYNAMODB_TABLE)
        result["dynamodb"] = "connected"
    except Exception as exc:  # noqa: BLE001 - report, don't fail /health
        logger.warning("Health check could not reach DynamoDB: %s", type(exc).__name__)
        result["dynamodb"] = f"error: {type(exc).__name__}" if owner else "error"
    return result


# ------------------------------------------------------------------ customers
# The Customers table has no tenant in its key, so customers are single-tenant BY DESIGN: they belong to
# the default tenant's business, and changing that would mean changing the live table. Menus and
# enquiries are filtered by the token's tenant; customers are instead reserved to the default tenant's
# administrators (auth.require_customer_admin), so an administrator of any other tenant gets a 403.


def _valid_customer_id(id: str) -> str:
    """The path id, or 404 when it could never be a customer's id (the same rule as when one is made:
    letters, digits, - and _, 64 characters at most). It never reaches DynamoDB, which would refuse an
    absurd key and turn a plain "no such customer" into a 502."""
    if not _CUSTOMER_ID_PATTERN.fullmatch(id):
        raise customer_service.CustomerNotFoundError("Customer not found.")
    return id


def _valid_path_id(value: str, missing: Exception) -> str:
    """The id from the address, or ``missing`` (a 404) when it could never be one: ids are made here
    (letters, digits, - and _, 64 characters at most). An absurd one never reaches DynamoDB, which would
    refuse the key and turn a plain "not found" into a 502 and an error log."""
    if not _PATH_ID_PATTERN.fullmatch(value):
        raise missing
    return value


def _unknown_menu() -> Exception:
    return menu_service.MenuNotFoundError("Menu not found.")


@app.post("/customers", response_model=CustomerOut, status_code=status.HTTP_201_CREATED,
          dependencies=[Depends(auth.require_customer_admin)])
def add_customer(
    name: str = Form(...),
    email: str = Form(...),
    mobile: str = Form(...),
    image: Optional[UploadFile] = File(None),
    id: Optional[str] = Form(None),
) -> CustomerOut:
    """Add a customer with an optional image and, if wanted, an id of your own."""
    image_data, content_type = _read_image(image)
    clean_name, clean_email, clean_mobile, customer_id = _validate_fields(name, email, mobile, id)
    return customer_service.create_customer(
        clean_name, clean_email, clean_mobile,
        image_data=image_data, content_type=content_type, customer_id=customer_id,
    )


@app.get("/customers", dependencies=[Depends(auth.require_customer_admin)])
def list_customers(
    limit: int = Query(1000, ge=1, le=1000),
    next_token: Optional[str] = Query(default=None, description="Token from a previous response to fetch the next page."),
) -> dict:
    """One page of customers, with fresh presigned image URLs.

    Returns {"customers": [...], "next_token": str|None}. Pass next_token back
    to fetch the following page; it is null when the table is exhausted.
    """
    exclusive_start = _decode_token(next_token)
    customers, next_key = customer_service.list_customers(limit, exclusive_start)
    return {"customers": customers, "next_token": _encode_token(next_key)}


@app.get("/customers/{id}", response_model=CustomerOut, dependencies=[Depends(auth.require_customer_admin)])
def get_customer(id: str) -> CustomerOut:
    return customer_service.get_customer(_valid_customer_id(id))


@app.put("/customers/{id}", response_model=CustomerOut, dependencies=[Depends(auth.require_customer_admin)])
def update_customer(
    id: str,
    name: Optional[str] = Form(None),
    email: Optional[str] = Form(None),
    mobile: Optional[str] = Form(None),
    image: Optional[UploadFile] = File(None),
) -> CustomerOut:
    """Update details; a new image file replaces the old one (old S3 object is cleaned up).

    Note: an empty-string field is treated as "unprovided" (None), so a field
    cannot be cleared by sending "" — send the field's absence to keep the old value.
    """
    _valid_customer_id(id)
    image_data, content_type = _read_image(image)
    try:
        upd = CustomerUpdate(
            name=name.strip() if name else None,
            email=email.strip().lower() if email else None,
            mobile=mobile.strip() if mobile else None,
        )
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=_clean_validation_errors(exc))

    return customer_service.update_customer(
        id,
        name=upd.name,
        email=str(upd.email) if upd.email else None,
        mobile=upd.mobile,
        image_data=image_data,
        content_type=content_type,
    )


@app.delete("/customers/{id}", status_code=status.HTTP_204_NO_CONTENT,
            dependencies=[Depends(auth.require_customer_admin)])
def delete_customer(id: str) -> Response:
    customer_service.delete_customer(_valid_customer_id(id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ------------------------------------------------------------------ sign-in


# Registering is public and every account costs a password hash, so it is limited: 10 accounts
# per 10 minutes from one computer. The count is kept in DynamoDB, so a restart does not reset it.
_register_limit = StoredRateLimit("register", limit=10, seconds=600)


@app.post("/api/auth/register", response_model=RegisterReceipt, status_code=status.HTTP_201_CREATED)
def register(data: RegisterRequest, request: Request, response: Response) -> RegisterReceipt:
    """Make an account. It gets the regular ``user`` role, which opens nothing for administrators."""
    response.headers["Cache-Control"] = "no-store"
    if not _register_limit.allow(rate_limit_key(request)):
        raise HTTPException(status_code=429, detail="Too many requests. Please try again in a few minutes.",
                            headers={"Retry-After": "600"})
    done = "Your account is ready. You can sign in now."
    if data.website:  # only a form-filling program fills the hidden field: pretend, store nothing
        return RegisterReceipt(username=data.username, email=str(data.email), message=done)
    admin_name = (config.ADMIN_USERNAME or "").lower()
    if admin_name and data.username.lower() == admin_name:
        raise user_service.UserExistsError("This username is taken. Choose another one.")
    if admin_name and str(data.email) == admin_name:
        # the administrator's name must never also be an account's: that sign-in would be ambiguous
        raise user_service.UserExistsError("An account with this email already exists. Sign in instead.")
    user = user_service.create_user(data.username, str(data.email), data.password, config.DEFAULT_TENANT_ID)
    return RegisterReceipt(username=user["username"], email=user["email"], message=done)


@app.post("/api/auth/login", response_model=TokenOut)
def login(body: LoginRequest, response: Response) -> TokenOut:
    """Sign-in by username or email (or the administrator's username). Returns a short-lived bearer token."""
    response.headers["Cache-Control"] = "no-store"
    account = auth.login(body.username, body.password, find_user=user_service.find_by_identifier,
                         roles_of=user_service.roles_of)
    token, lifetime = auth.issue_token(account)
    return TokenOut(access_token=token, expires_in=lifetime, username=account.username, name=account.name,
                    role=account.role, roles=list(account.roles), tenant_id=account.tenant_id)


@app.post("/api/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(account: auth.Account = Depends(auth.require_account)) -> Response:
    """Sign out: this token stops working at once, wherever it is kept."""
    auth.revoke(account)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/auth/me")
def me(response: Response, account: auth.Account = Depends(auth.require_account)) -> dict:
    """Who the token belongs to, with the roles held right now (also a cheap way to check a token)."""
    response.headers["Cache-Control"] = "no-store"
    email = account.email or None  # read together with the account when the token was checked
    return {"user_id": account.user_id or None, "username": account.username, "name": account.name,
            "email": email, "role": account.role, "roles": list(account.roles), "tenant_id": account.tenant_id}


# ------------------------------------------------------------------ users and roles (administrators)


@app.get("/api/users", response_model=list[UserOut])
def list_users(response: Response, admin: auth.Account = Depends(auth.require_admin)) -> list[UserOut]:
    """The tenant's accounts and their roles. Never the password hashes."""
    response.headers["Cache-Control"] = "no-store"
    return [UserOut(user_id=u["user_id"], username=u["username"], email=u["email"],
                    status=u.get("status", "active"), roles=u["roles"],
                    created_at=u.get("created_at", ""), updated_at=u.get("updated_at", ""))
            for u in user_service.list_users(admin.tenant_id)]


@app.get("/api/roles", response_model=list[RoleOut])
def list_roles(response: Response, admin: auth.Account = Depends(auth.require_admin)) -> list[RoleOut]:
    response.headers["Cache-Control"] = "no-store"
    return [RoleOut(role_id=r["role_id"], role_name=r.get("role_name", r["role_id"]),
                    description=r.get("description", ""), created_at=r.get("created_at", ""))
            for r in user_service.list_roles()]


@app.post("/api/users/{user_id}/roles", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def give_role(user_id: str, data: RoleAssign, admin: auth.Account = Depends(auth.require_admin)) -> UserOut:
    _valid_path_id(user_id, user_service.UserNotFoundError("User not found."))
    user_service.assign_role(user_id, data.role_id, admin.tenant_id)
    return _user_out(user_id, admin.tenant_id)


@app.delete("/api/users/{user_id}/roles/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
def take_role(user_id: str, role_id: str, admin: auth.Account = Depends(auth.require_admin)) -> Response:
    if user_id == admin.user_id and role_id == auth.ROLE_ADMIN:
        raise HTTPException(status_code=409, detail="You cannot remove your own administrator role.")
    _valid_path_id(user_id, user_service.UserNotFoundError("User not found."))
    _valid_path_id(role_id, user_service.RoleNotFoundError("Role not found."))
    user_service.remove_role(user_id, role_id, admin.tenant_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.put("/api/users/{user_id}/status", response_model=UserOut)
def set_user_status(user_id: str, data: StatusChange, response: Response,
                    admin: auth.Account = Depends(auth.require_admin)) -> UserOut:
    """Activate or deactivate an account. A deactivated account cannot sign in and its sessions end at once."""
    response.headers["Cache-Control"] = "no-store"
    if user_id == admin.user_id and data.status != "active":
        raise HTTPException(status_code=409, detail="You cannot deactivate your own account.")
    _valid_path_id(user_id, user_service.UserNotFoundError("User not found."))
    user_service.set_status(user_id, data.status, admin.tenant_id)
    return _user_out(user_id, admin.tenant_id)


def _user_out(user_id: str, tenant_id: str) -> UserOut:
    found = user_service.get_user(user_id)  # the role was just given, so the account exists
    return UserOut(user_id=found["user_id"], username=found["username"], email=found["email"],
                   status=found.get("status", "active"), roles=user_service.roles_of(user_id),
                   created_at=found.get("created_at", ""), updated_at=found.get("updated_at", ""))


# ------------------------------------------------------------------ menus
# Menus change when an administrator edits them, so no browser or proxy may keep a copy.


@app.get("/api/menus", response_model=list[MenuOut])
def list_menus(response: Response, admin: Optional[auth.Account] = Depends(auth.optional_admin)) -> list[MenuOut]:
    """Administrators get every menu of their tenant; visitors get only the public ones (active, with
    every menu above them active), each main menu followed by its submenus."""
    response.headers["Cache-Control"] = "no-store"
    if admin:
        return menu_service.list_menus(admin.tenant_id)
    return menu_service.list_menus(config.DEFAULT_TENANT_ID, active_only=True)


@app.get("/api/menus/{menu_id}", response_model=MenuOut)
def get_menu(menu_id: str, response: Response,
             admin: Optional[auth.Account] = Depends(auth.optional_admin)) -> MenuOut:
    response.headers["Cache-Control"] = "no-store"
    _valid_path_id(menu_id, _unknown_menu())
    if admin:
        return menu_service.get_menu(admin.tenant_id, menu_id)
    return menu_service.get_menu(config.DEFAULT_TENANT_ID, menu_id, active_only=True)


@app.post("/api/menus", response_model=MenuOut, status_code=status.HTTP_201_CREATED)
def create_menu(data: MenuCreate, admin: auth.Account = Depends(auth.require_admin)) -> MenuOut:
    return menu_service.create_menu(admin.tenant_id, data)


@app.put("/api/menus/{menu_id}", response_model=MenuOut)
def update_menu(menu_id: str, data: MenuUpdate, admin: auth.Account = Depends(auth.require_admin)) -> MenuOut:
    """Change any of name, URL, order, status or style. A field left out keeps its value."""
    _valid_path_id(menu_id, _unknown_menu())
    return menu_service.update_menu(admin.tenant_id, menu_id, data)


@app.delete("/api/menus/{menu_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_menu(menu_id: str, cascade: bool = Query(False, description="Also delete the menu's submenus."),
                admin: auth.Account = Depends(auth.require_admin)) -> Response:
    _valid_path_id(menu_id, _unknown_menu())
    menu_service.delete_menu(admin.tenant_id, menu_id, cascade=cascade)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ------------------------------------------------------------------ website content (content_api.py)

app.include_router(build_content_router(_read_image))

# ------------------------------------------------------------------ forgot password (reset_api.py)

app.include_router(reset_router)


# ------------------------------------------------------------------ enquiries

# The form is public, so it is limited: 20 enquiries per 10 minutes from one computer (kept in DynamoDB too).
_enquiry_limit = StoredRateLimit("enquiry", limit=20, seconds=600)


@app.post("/api/inquiries", response_model=InquiryReceipt, status_code=status.HTTP_201_CREATED)
def send_inquiry(data: InquiryCreate, request: Request) -> InquiryReceipt:
    """A Book Now or Request a Quote form. Anyone may send one; only administrators read them."""
    if not _enquiry_limit.allow(rate_limit_key(request)):
        raise HTTPException(status_code=429, detail="Too many requests. Please try again in a few minutes.",
                            headers={"Retry-After": "600"})
    thanks = "Thank you. We have your request and will contact you soon."
    if data.website:  # only a form-filling program fills the hidden field: pretend, store nothing
        return InquiryReceipt(reference="00000000", message=thanks)
    inquiry_id = inquiry_service.create_inquiry(config.DEFAULT_TENANT_ID, data)
    return InquiryReceipt(reference=inquiry_id[:8].upper(), message=thanks)


@app.get("/api/inquiries", response_model=list[InquiryOut])
def list_inquiries(status_filter: Optional[str] = Query(default=None, alias="status", pattern="^(new|handled)$"),
                   admin: auth.Account = Depends(auth.require_admin)) -> list[InquiryOut]:
    return inquiry_service.list_inquiries(admin.tenant_id, status_filter)


@app.put("/api/inquiries/{inquiry_id}", response_model=InquiryOut)
def update_inquiry(inquiry_id: str, data: InquiryUpdate,
                   admin: auth.Account = Depends(auth.require_admin)) -> InquiryOut:
    _valid_path_id(inquiry_id, inquiry_service.InquiryNotFoundError("Enquiry not found."))
    return inquiry_service.set_status(admin.tenant_id, inquiry_id, data.status)


@app.delete("/api/inquiries/{inquiry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_inquiry(inquiry_id: str, admin: auth.Account = Depends(auth.require_admin)) -> Response:
    _valid_path_id(inquiry_id, inquiry_service.InquiryNotFoundError("Enquiry not found."))
    inquiry_service.delete_inquiry(admin.tenant_id, inquiry_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
