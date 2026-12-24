"""Request and response shapes of the Forgot Password API (see reset_api.py)."""
import re

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from models import MAX_FIELD_LEN

_CODE = re.compile(r"\d{6}")
_TOKEN = re.compile(r"[A-Za-z0-9_-]{20,100}")


def _clean_email(cls, v: EmailStr) -> str:
    if len(str(v)) > MAX_FIELD_LEN:
        raise ValueError("Email is too long.")
    return str(v).lower()


class ResetRequest(BaseModel):
    """Ask for a code to be sent to this email."""

    model_config = ConfigDict(extra="forbid")

    email: EmailStr

    clean_email = field_validator("email")(_clean_email)


class ResetVerify(BaseModel):
    """The six digits from the email."""

    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    code: str = Field(max_length=20)

    clean_email = field_validator("email")(_clean_email)

    @field_validator("code")
    @classmethod
    def _code(cls, v: str) -> str:
        v = "".join(v.split())  # "123 456" pasted with a space is still 123456
        if not _CODE.fullmatch(v):
            raise ValueError("Enter the 6-digit code from the email.")
        return v


class ResetConfirm(BaseModel):
    """The new password, with the proof (``reset_token``) that the code was entered."""

    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    reset_token: str = Field(max_length=200)
    new_password: str = Field(max_length=1000)  # the real limit is checked with a readable message
    confirm_password: str = Field(max_length=1000)

    clean_email = field_validator("email")(_clean_email)

    @field_validator("reset_token")
    @classmethod
    def _token(cls, v: str) -> str:
        if not _TOKEN.fullmatch(v):
            raise ValueError("This password reset is no longer valid. Please start again.")
        return v

    @model_validator(mode="after")
    def _match(self):
        if self.new_password != self.confirm_password:
            raise ValueError("The two passwords do not match.")
        return self


class ResetRequested(BaseModel):
    message: str
    expires_in: int     # seconds the code works
    resend_after: int   # seconds before another code may be asked for


class ResetVerified(BaseModel):
    reset_token: str
    expires_in: int     # seconds the token works


class ResetDone(BaseModel):
    message: str
