from contextlib import asynccontextmanager
from datetime import datetime, timezone
import hashlib

import asyncio
import os

import httpx
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse

from app.config import SPA_DIST, UPSTREAM_BASE_URL, UPSTREAM_TIMEOUT_SECONDS
from app.routers import audit as audit_router
from app.routers import auth as auth_router
from app.routers import chat_logs as chat_logs_router
from app.routers import common as common_router
from app.routers import dashboard as dashboard_router
from app.routers import equipment_owner as equipment_owner_router
from app.routers import farm_landlord as farm_landlord_router
from app.routers import farmer as farmer_router
from app.routers import gurukul_instructor as gurukul_instructor_router
from app.routers import market as market_router
from app.routers import milk_vendor as milk_vendor_router
from app.routers import notifications as notifications_router
from app.routers import transporter as transporter_router
from app.routers import women_hub as women_hub_router
from app.routers import operations as operations_router
from app.routers import reports as reports_router
from app.routers import users as users_router
from app.routers import vyapari as vyapari_router

SPA_INDEX = SPA_DIST / "index.html"
# vite empties dist/ at the start of every rebuild; a request landing in that
# window waits for the fresh files instead of erroring. Overridable for tests.
REBUILD_WAIT_SECONDS = int(os.environ.get("SPA_REBUILD_WAIT", "20"))

REBUILDING_HTML = """<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" />
<meta http-equiv="refresh" content="5" />
<title>Agrovercity Superadmin — updating</title></head>
<body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f0fdf4;color:#166534">
<p>Updating the application&hellip; this page refreshes itself in 5 seconds.</p>
</body></html>"""


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.http = httpx.AsyncClient(
        base_url=UPSTREAM_BASE_URL,
        timeout=UPSTREAM_TIMEOUT_SECONDS,
    )
    yield
    await app.state.http.aclose()


def create_app() -> FastAPI:
    app = FastAPI(title="Agrovercity Superadmin Gateway", version="0.1.0", lifespan=lifespan)

    @app.get("/api/version")
    async def app_version():
        """Build identity of the served SPA. The open client polls this to
        detect a fresh deployment and offer a reload instead of silently
        running stale code and stale data."""
        try:
            content = SPA_INDEX.read_bytes()
        except OSError:
            return JSONResponse(
                status_code=503,
                content={"error": {"code": "REBUILDING", "message": "application is being updated"}},
            )
        newest = 0.0
        assets_dir = SPA_DIST / "assets"
        if assets_dir.is_dir():
            for entry in assets_dir.iterdir():
                try:
                    newest = max(newest, entry.stat().st_mtime)
                except OSError:
                    continue
        return {
            "version": hashlib.sha256(content).hexdigest()[:12],
            "builtAt": datetime.fromtimestamp(newest, timezone.utc).isoformat() if newest else None,
        }

    @app.exception_handler(RequestValidationError)
    async def request_validation_handler(request: Request, exc: RequestValidationError):
        """Same error envelope as the upstream API so the UI can show per-field
        messages instead of a bare failure status."""
        field_errors: dict[str, str] = {}
        for err in exc.errors():
            loc = [str(p) for p in err.get("loc", []) if p not in ("body", "query", "path")]
            field_errors[".".join(loc) or "body"] = err.get("msg", "invalid value")
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "request validation failed",
                    "fieldErrors": field_errors,
                }
            },
        )

    app.include_router(auth_router.router)
    app.include_router(dashboard_router.router)
    app.include_router(dashboard_router.personas_router)
    app.include_router(users_router.router)
    app.include_router(reports_router.router)
    app.include_router(audit_router.router)
    app.include_router(market_router.router)
    app.include_router(operations_router.router)
    app.include_router(common_router.router)
    app.include_router(chat_logs_router.router)
    app.include_router(notifications_router.router)
    app.include_router(vyapari_router.router)
    app.include_router(equipment_owner_router.router)
    app.include_router(farm_landlord_router.router)
    app.include_router(farmer_router.router)
    app.include_router(gurukul_instructor_router.router)
    app.include_router(milk_vendor_router.router)
    app.include_router(transporter_router.router)
    app.include_router(women_hub_router.router)

    @app.get("/api/health")
    async def health():
        return {"status": "ok", "upstream": UPSTREAM_BASE_URL}

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa(full_path: str):
        candidate = (SPA_DIST / full_path).resolve()
        in_spa = bool(full_path) and SPA_DIST.resolve() in candidate.parents
        if in_spa and candidate.is_file():
            response = FileResponse(candidate)
            if full_path.startswith("assets/"):
                response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            return response
        if in_spa and "." in full_path.rsplit("/", 1)[-1]:
            # File-like path that doesn't exist — never serve index.html for
            # these: stale caches would render a blank page (HTML served as
            # JS/CSS). Hashed bundles are content-addressed: a rebuild writes
            # a NEW name, so a missing old bundle never reappears — only wait
            # out a short mid-write window for fresh bundles, then fail fast
            # so stale tabs hit the self-healing shell reload instead of
            # hanging on a dead request.
            wait_seconds = min(REBUILD_WAIT_SECONDS, 2) if full_path.startswith("assets/") else REBUILD_WAIT_SECONDS
            for _ in range(wait_seconds * 4):
                if candidate.is_file():
                    return FileResponse(candidate)
                await asyncio.sleep(0.25)
            return JSONResponse({"error": {"code": "NOT_FOUND", "message": f"{full_path} not found", "fieldErrors": {}}}, status_code=404)
        # Client-side route → serve the app shell; if a rebuild emptied dist/,
        # wait for the fresh shell instead of erroring.
        for _ in range(REBUILD_WAIT_SECONDS * 4):
            if SPA_INDEX.is_file():
                break
            await asyncio.sleep(0.25)
        if not SPA_INDEX.is_file():
            return HTMLResponse(REBUILDING_HTML, status_code=503, headers={"Retry-After": "5"})
        # Never cache the shell, so a stale copy can never reference hashed
        # bundles that no longer exist after a rebuild.
        response = FileResponse(SPA_INDEX)
        response.headers["Cache-Control"] = "no-store, must-revalidate"
        return response

    return app


app = create_app()
