"""Application configuration.

All AWS and application settings are read from environment variables
(typically a local .env file, which must never be committed).
"""
import os

from dotenv import load_dotenv

load_dotenv()


# --- AWS ---
# The APP_AWS_* names exist for hosts such as Vercel that reserve AWS_REGION and AWS_ACCESS_KEY_*
# for themselves (and would otherwise point the app at the wrong region). They win when set.
AWS_REGION = os.getenv("APP_AWS_REGION") or os.getenv("AWS_REGION", "us-east-1")
# Normally unset: boto3 then uses AWS_PROFILE, ~/.aws/credentials or an IAM role.
AWS_ACCESS_KEY_ID = os.getenv("APP_AWS_ACCESS_KEY_ID") or os.getenv("AWS_ACCESS_KEY_ID") or None
AWS_SECRET_ACCESS_KEY = os.getenv("APP_AWS_SECRET_ACCESS_KEY") or os.getenv("AWS_SECRET_ACCESS_KEY") or None

# Off by default: the API then answers only the computer it runs on (see access.py). Set to 1 ONLY for a
# deliberate hosted deployment (e.g. Vercel), where requests arrive through the host's proxy.
PUBLIC_DEPLOYMENT = os.getenv("PUBLIC_DEPLOYMENT", "").strip().lower() in ("1", "true", "yes")

DYNAMODB_TABLE = os.getenv("DYNAMODB_TABLE", "Customers")
# Website navigation menus live in their own table, never mixed with customers.
# Key: tenant_id (partition) + menu_id (sort), so one table serves many tenants.
MENUS_TABLE = os.getenv("MENUS_TABLE", "Menus")
# Booking and quote requests sent from the website; same tenant-keyed layout.
INQUIRIES_TABLE = os.getenv("INQUIRIES_TABLE", "Inquiries")
# The website's content and picture library (key tenant_id + content_id), see content_service.py.
CONTENT_TABLE = os.getenv("CONTENT_TABLE", "SiteContent")
# Accounts, roles and which account holds which role (see user_service.py).
USERS_TABLE = os.getenv("USERS_TABLE", "Users")                # key: user_id
ROLES_TABLE = os.getenv("ROLES_TABLE", "Roles")                # key: role_id
USER_ROLES_TABLE = os.getenv("USER_ROLES_TABLE", "UserRoles")  # key: user_id (partition) + role_id (sort)
S3_BUCKET = os.getenv("S3_BUCKET")

# --- Admin sign-in (menu management) ---
# Set with `python set_admin.py`. Only a password *hash* is stored, never the password.
DEFAULT_TENANT_ID = os.getenv("DEFAULT_TENANT_ID", "default")
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME") or None
ADMIN_PASSWORD_HASH = os.getenv("ADMIN_PASSWORD_HASH") or None
AUTH_SECRET = os.getenv("AUTH_SECRET") or None  # signs login tokens; at least 32 characters
AUTH_TOKEN_TTL_MINUTES = int(os.getenv("AUTH_TOKEN_TTL_MINUTES", "60"))

# --- Email (the password-reset code is sent with Amazon SES) ---
# EMAIL_SENDER must be an address or domain verified in SES, for example "SS Home Stay <no-reply@example.com>".
# Without it the Forgot Password feature answers "not set up" and sends nothing.
EMAIL_SENDER = os.getenv("EMAIL_SENDER") or None
SES_REGION = os.getenv("SES_REGION") or AWS_REGION
SES_CONFIGURATION_SET = os.getenv("SES_CONFIGURATION_SET") or None  # optional, for SES delivery metrics
SITE_NAME = os.getenv("SITE_NAME", "SS Home Stay")

# --- App ---
ALLOWED_IMAGE_CONTENT_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
MAX_IMAGE_SIZE_BYTES = int(os.getenv("MAX_IMAGE_SIZE_MB", "5")) * 1024 * 1024
PRESIGN_EXPIRY_SECONDS = int(os.getenv("PRESIGN_EXPIRY_SECONDS", str(60 * 60 * 12)))  # 12h


def parse_origins(value: str) -> list[str]:
    """The web addresses of the app. "*" is dropped: it would let any website in."""
    return [origin.strip() for origin in value.split(",") if origin.strip() not in ("", "*")]


FRONTEND_ORIGINS = parse_origins(
    os.getenv("FRONTEND_ORIGINS", "http://localhost:5173,http://localhost:3000"))


def settings_summary() -> dict:
    """Non-secret settings, shown by /health."""
    return {
        "aws_region": AWS_REGION,
        "dynamodb_table": DYNAMODB_TABLE,
        "menus_table": MENUS_TABLE,
        "inquiries_table": INQUIRIES_TABLE,
        "content_table": CONTENT_TABLE,
        "users_table": USERS_TABLE,
        "roles_table": ROLES_TABLE,
        "user_roles_table": USER_ROLES_TABLE,
        "admin_configured": bool(ADMIN_USERNAME and ADMIN_PASSWORD_HASH and AUTH_SECRET),
        "s3_bucket": S3_BUCKET or "(not configured)",
        "email_configured": bool(EMAIL_SENDER),
        "ses_region": SES_REGION,
        "max_image_size_mb": MAX_IMAGE_SIZE_BYTES // (1024 * 1024),
    }
