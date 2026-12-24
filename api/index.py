"""Vercel entry point: serves the existing FastAPI app (backend/main.py) unchanged.

The website and the API share one domain, and the site's own pages (/customers, /admin ...) share names
with API routes, so on Vercel the API lives under /_api (the frontend is built with
VITE_API_BASE_URL=/_api). This wrapper removes that prefix, so the backend sees the same paths it
always has and needs no changes to its routes or middleware.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from main import app as backend  # noqa: E402

_PREFIX = "/_api"


class Application:
    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket") and scope["path"].startswith(_PREFIX):
            scope = dict(scope)
            scope["path"] = scope["path"][len(_PREFIX):] or "/"
            raw = scope.get("raw_path")
            if raw and raw.startswith(_PREFIX.encode()):
                scope["raw_path"] = raw[len(_PREFIX):] or b"/"
        await self.inner(scope, receive, send)


app = Application(backend)
