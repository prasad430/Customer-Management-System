"""Routes of the Forgot Password API; included in main.py. All are public (the person has no sign-in).

  POST /api/auth/password-reset/request   email         -> a code is emailed, if the account exists (503 when
                                                           the email could not be sent)
  POST /api/auth/password-reset/verify    email, code   -> a one-time reset token
  POST /api/auth/password-reset/confirm   email, token, new password -> the password is changed

What an observer can learn is kept to nothing:
* ``request`` answers the same (202, same words) for an email that has an account and one that has
  none, as long as nothing goes wrong. The code is sent *before* the answer, so "a code is on its way"
  is only said once Amazon SES has accepted the message; when SES refuses it the answer is 503 and says
  so. (That failure, and the time a real send takes, can show that an account exists; the limits below,
  which count every email alike, are what keeps that from being used to list accounts.)
* ``verify`` and ``confirm`` answer the same 400 for every kind of failure.
Limits are kept in the Users table (see ratelimit.py), so a restart does not start them over.
"""
import hashlib
import logging

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response, status

import email_service
import reset_service
from access import rate_limit_key
from database import AWSError
from ratelimit import StoredRateLimit
from reset_models import ResetConfirm, ResetDone, ResetRequest, ResetRequested, ResetVerified, ResetVerify

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth/password-reset", tags=["password reset"])

# Per computer, and per email address (hashed: the address is not stored).
_request_ip = StoredRateLimit("pwreset-ip", limit=10, seconds=600)
_request_cooldown = StoredRateLimit("pwreset-wait", limit=1, seconds=reset_service.RESEND_AFTER_SECONDS)
_request_hourly = StoredRateLimit("pwreset-hour", limit=5, seconds=3600)
_verify_ip = StoredRateLimit("pwverify-ip", limit=30, seconds=600)
_verify_email = StoredRateLimit("pwverify-email", limit=10, seconds=900)
_confirm_ip = StoredRateLimit("pwconfirm-ip", limit=20, seconds=600)
_LIMITS = (_request_ip, _request_cooldown, _request_hourly, _verify_ip, _verify_email, _confirm_ip)

REQUESTED = "If that email belongs to an account, a verification code is on its way. It expires in 5 minutes."
NOT_SENT = "We could not send the verification email right now. Please try again in a few minutes, or contact the site's administrator."
INVALID_CODE = "That code is not correct or has expired. Check the email, or ask for a new code."
INVALID_RESET = "This password reset is no longer valid. Please start again."


def reset_limits() -> None:
    """Forget the in-memory counts (used by tests)."""
    for limit in _LIMITS:
        limit.reset()


def _too_many(seconds: int = 600) -> HTTPException:
    return HTTPException(status_code=429, detail="Too many requests. Please wait a little before trying again.",
                         headers={"Retry-After": str(seconds)})


def _email_key(email: str) -> str:
    return hashlib.sha256(email.encode()).hexdigest()


def _not_sent(key: str) -> HTTPException:
    """The answer when no code could be sent. Whatever went wrong (Amazon SES, DynamoDB) the visitor gets
    these same words, and the cause stays in the server log. The place the attempt took in the per-email
    limits is given back, so a fault of ours does not lock the person out for a minute or an hour. The
    per-computer limit keeps its count: it is what stops a failing request being repeated at will."""
    for limit in (_request_cooldown, _request_hourly):
        limit.release(key)
    return HTTPException(status_code=503, detail=NOT_SENT, headers={"Cache-Control": "no-store"})


@router.post("/request", response_model=ResetRequested, status_code=status.HTTP_202_ACCEPTED)
def request_code(data: ResetRequest, request: Request, response: Response) -> ResetRequested:
    response.headers["Cache-Control"] = "no-store"
    reset_service.ready()  # a fact about the server, not about the email
    if not _request_ip.allow(rate_limit_key(request)):
        raise _too_many()
    key = _email_key(data.email)
    if not _request_cooldown.allow(key):
        raise _too_many(reset_service.RESEND_AFTER_SECONDS)
    if not _request_hourly.allow(key):
        raise _too_many(3600)
    try:
        user = reset_service.find_active_user(data.email)
        if user:
            reset_service.send_code(user)  # the answer waits for SES to accept the message
        else:
            reset_service.decoy_read()
    except email_service.EmailError:  # already in the log, with SES's error code
        raise _not_sent(key) from None
    except (AWSError, ClientError, BotoCoreError):
        logger.error("A password-reset code could not be made.", exc_info=True)
        raise _not_sent(key) from None
    return ResetRequested(message=REQUESTED, expires_in=reset_service.CODE_TTL_SECONDS,
                          resend_after=reset_service.RESEND_AFTER_SECONDS)


@router.post("/verify", response_model=ResetVerified)
def verify_code(data: ResetVerify, request: Request, response: Response) -> ResetVerified:
    response.headers["Cache-Control"] = "no-store"
    reset_service.ready()
    if not _verify_ip.allow(rate_limit_key(request)) or not _verify_email.allow(_email_key(data.email)):
        raise _too_many()
    try:
        token = reset_service.verify_code(data.email, data.code)
    except reset_service.InvalidCodeError:
        raise HTTPException(status_code=400, detail=INVALID_CODE) from None
    return ResetVerified(reset_token=token, expires_in=reset_service.TOKEN_TTL_SECONDS)


@router.post("/confirm", response_model=ResetDone)
def confirm(data: ResetConfirm, request: Request, response: Response, background: BackgroundTasks) -> ResetDone:
    response.headers["Cache-Control"] = "no-store"
    reset_service.ready()
    if not _confirm_ip.allow(rate_limit_key(request)):
        raise _too_many()
    try:
        user = reset_service.reset_password(data.email, data.reset_token, data.new_password)
    except reset_service.InvalidResetError:
        raise HTTPException(status_code=400, detail=INVALID_RESET) from None
    except reset_service.WeakPasswordError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    background.add_task(reset_service.send_changed_notice, user)
    return ResetDone(message="Your password has been changed. Sign in with the new password.")
