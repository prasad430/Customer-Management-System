"""Email, sent with Amazon SES (the password-reset code and the notice that a password changed).

The sender is ``EMAIL_SENDER`` (an address or domain verified in SES). Credentials are the ones the
rest of the app already uses (the standard boto3 chain), never anything in this file. A message is
logged by *kind* and SES's error code only: never its text, which holds a code, and not the address
it went to.
"""
import logging
from html import escape
from typing import Optional

from botocore.exceptions import BotoCoreError, ClientError

import config
from database import AWSError, get_ses

logger = logging.getLogger(__name__)


class _KeepMailOutOfDebugLogs(logging.Filter):
    """boto3 can log every request it makes when debug logging is on, and a request to SES holds the
    whole message, so the code. Those records (and only those) are dropped."""

    def filter(self, record: logging.LogRecord) -> bool:
        return "SendEmail" not in record.getMessage()


logging.getLogger("botocore.endpoint").addFilter(_KeepMailOutOfDebugLogs())


class EmailError(AWSError):
    """The email could not be sent."""


class EmailNotConfiguredError(EmailError):
    """EMAIL_SENDER is not set, so nothing can be sent."""


def is_configured() -> bool:
    return bool(config.EMAIL_SENDER)


def send(to: str, subject: str, text: str, html: Optional[str] = None, kind: str = "email") -> None:
    """Send one message. Raises EmailError (never with the message or the address in its text)."""
    if not config.EMAIL_SENDER:
        raise EmailNotConfiguredError("Email is not set up. Set EMAIL_SENDER to an address verified in Amazon SES.")
    body = {"Text": {"Data": text, "Charset": "UTF-8"}}
    if html:
        body["Html"] = {"Data": html, "Charset": "UTF-8"}
    arguments = {
        "FromEmailAddress": config.EMAIL_SENDER,
        "Destination": {"ToAddresses": [to]},
        "Content": {"Simple": {"Subject": {"Data": subject, "Charset": "UTF-8"}, "Body": body}},
    }
    if config.SES_CONFIGURATION_SET:
        arguments["ConfigurationSetName"] = config.SES_CONFIGURATION_SET
    try:
        get_ses().send_email(**arguments)
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code", "unknown")
        logger.error("Amazon SES refused a %s message (%s).", kind, code)
        raise EmailError(f"The email could not be sent ({code}).") from None
    except BotoCoreError as exc:
        logger.error("Amazon SES could not be reached for a %s message (%s).", kind, type(exc).__name__)
        raise EmailError("The email could not be sent.") from None


def _page(heading: str, before: list[str], code: Optional[str] = None, after: Optional[list[str]] = None) -> str:
    """A small, plain HTML version of the message (no images, no links to follow)."""
    def paragraphs(lines):
        return "".join(f'<p style="margin:0 0 12px">{escape(line)}</p>' for line in lines)
    shown = (f'<p style="margin:16px 0;font-size:30px;letter-spacing:8px;font-weight:700;color:#cb4914">{escape(code)}</p>'
             if code else "")
    return ('<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#1f262c;max-width:480px">'
            f'<h2 style="margin:0 0 16px;color:#3f4d57">{escape(heading)}</h2>'
            f'{paragraphs(before)}{shown}{paragraphs(after or [])}</div>')


def send_reset_code(to: str, code: str, minutes: int) -> None:
    name = config.SITE_NAME
    subject = f"{code} is your {name} password reset code"
    lines = [f"Use this code to reset your {name} password. It works once and expires in {minutes} minutes.",
             "If you did not ask to reset your password, you can ignore this email: your password has not changed.",
             f"{name} will never ask you for this code by phone or message."]
    text = f"{lines[0]}\n\nYour code: {code}\n\n{lines[1]}\n{lines[2]}\n"
    send(to, subject, text, _page("Your password reset code", lines[:1], code, lines[1:]), kind="reset-code")


def send_password_changed(to: str) -> None:
    name = config.SITE_NAME
    lines = [f"The password of your {name} account was just changed, and any other sign-in was ended.",
             "If this was you, nothing more is needed. If it was not, reset your password again now and "
             "contact the site's administrator."]
    send(to, f"Your {name} password was changed", "\n\n".join(lines) + "\n", _page("Password changed", lines),
         kind="password-changed")
