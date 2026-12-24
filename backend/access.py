"""Who may use the API.

The app is for one person, on the computer it runs on. Besides the administrator's
sign-in (auth.py), these checks apply to every request, before anything else:

- the connection comes from this computer and was not forwarded by a proxy or tunnel,
- the request is addressed to this computer by a local name (so a website cannot
  point its own domain here), and
- a browser page making the request belongs to the app, not to another website.
"""
import ipaddress
from typing import Optional
from urllib.parse import urlsplit

from fastapi import Request
from fastapi.responses import JSONResponse

import config

_LOCAL_HOSTS = {"127.0.0.1", "::1", "localhost"}
_PROXY_HEADERS = ("forwarded", "x-forwarded-for", "x-forwarded-host", "x-real-ip")


def _client_address(request: Request) -> str:
    """The connecting address, with an IPv4-mapped IPv6 one (``::ffff:127.0.0.1``, which a server
    listening on both IPv4 and IPv6 reports for a local connection) written as the IPv4 address it wraps.
    Only the spelling changes: ``::ffff:10.0.0.1`` becomes ``10.0.0.1`` and is still refused."""
    client = request.client.host if request.client else ""
    try:
        address = ipaddress.ip_address(client)
    except ValueError:
        return client
    mapped = getattr(address, "ipv4_mapped", None)
    return str(mapped) if mapped else client


def rate_limit_key(request: Request) -> str:
    """Who a request counts as for the public forms' limits: every spelling of this computer
    (127.0.0.1, ::1, ::ffff:127.0.0.1) is one key, so alternating them does not multiply the allowance."""
    if config.PUBLIC_DEPLOYMENT:
        # behind the host's proxy the connecting address is the proxy's; the host sets this header itself
        forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        if forwarded:
            return forwarded
    client = _client_address(request)
    return "127.0.0.1" if client in _LOCAL_HOSTS else client


def _is_from_this_computer(request: Request) -> bool:
    client = _client_address(request)
    host = urlsplit(f"//{request.headers.get('host', '')}").hostname
    return (client in _LOCAL_HOSTS and host in _LOCAL_HOSTS
            and not any(name in request.headers for name in _PROXY_HEADERS))


def _is_from_the_app(request: Request) -> bool:
    origin = request.headers.get("origin")
    if not origin:  # not a cross-site browser request
        return True
    return origin in config.FRONTEND_ORIGINS or urlsplit(origin).netloc == request.headers.get("host")


def refusal(request: Request) -> Optional[str]:
    """Why this request must not be served, or None when it may."""
    if not config.PUBLIC_DEPLOYMENT and not _is_from_this_computer(request):
        return "This app only accepts requests from the computer it runs on."
    if not _is_from_the_app(request):
        return "This website is not allowed to use the app."
    return None


class LocalOnly:
    """Middleware, so that routes added later are protected without anyone remembering."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            reason = refusal(Request(scope))
            if reason:
                return await JSONResponse({"detail": reason}, status_code=403)(scope, receive, send)
        return await self.inner(scope, receive, send)
