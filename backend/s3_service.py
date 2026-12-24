"""S3 helpers: secure image storage and presigned-URL generation.

Images are never stored by the app; they live only in a private S3 bucket.
Clients receive time-limited presigned GET URLs, so the bucket stays
private while images remain viewable.
"""
import uuid

from botocore.exceptions import BotoCoreError, ClientError

import config
from database import AWSError, get_s3, raise_aws_error


def new_image_key(content_type: str) -> str:
    """Build a unique S3 object key like customers/<uuid><ext>."""
    ext = config.ALLOWED_IMAGE_CONTENT_TYPES.get(content_type)
    if not ext:
        raise AWSError(f"Content type '{content_type}' is not an allowed image type.")
    return f"customers/{uuid.uuid4().hex}{ext}"


def new_site_key(tenant_id: str, content_type: str) -> str:
    """A unique key for a website picture: site/<tenant>/<uuid><ext>, apart from customer photos."""
    ext = config.ALLOWED_IMAGE_CONTENT_TYPES.get(content_type)
    if not ext:
        raise AWSError(f"Content type '{content_type}' is not an allowed image type.")
    return f"site/{tenant_id}/{uuid.uuid4().hex}{ext}"


def upload_image(key: str, data: bytes, content_type: str) -> str:
    """Upload raw image bytes to the private bucket. Returns the object key."""
    s3 = get_s3()
    try:
        s3.put_object(
            Bucket=config.S3_BUCKET,
            Key=key,
            Body=data,
            ContentType=content_type,
        )
        # Verify the object actually landed (guards against silent throttling).
        s3.head_object(Bucket=config.S3_BUCKET, Key=key)
        return key
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "S3 upload")


def get_presigned_url(key: str) -> str:
    """Return a time-limited HTTPS URL for a private S3 object."""
    try:
        return get_s3().generate_presigned_url(
            "get_object",
            Params={"Bucket": config.S3_BUCKET, "Key": key},
            ExpiresIn=config.PRESIGN_EXPIRY_SECONDS,
        )
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "presigned URL generation")


def delete_image(key: str) -> None:
    """Remove an S3 object. A key that is not there is already-gone: S3 answers 204 for it, so
    that is not an error and needs no special case.

    Every failure, including AccessDenied, raises AWSError so the caller
    can record that the photo is still stored.
    """
    try:
        get_s3().delete_object(Bucket=config.S3_BUCKET, Key=key)
    except (ClientError, BotoCoreError) as exc:
        raise_aws_error(exc, "S3 delete")
