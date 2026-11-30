"""Module 06 — Reports & Exports: one export engine for the whole superadmin.

Sources mirror the navbar exactly (modules, personas, common features,
operations catalog). Preview and export read the SAME rows through the
gateway's own view endpoints, so a rebuilt export is byte-identical to the
module page's quick export by construction. Long exports run as file-backed
async jobs (queued → running → ready/failed) so the UI never blocks; every
job is audited with reason, operator and the filter snapshot.
"""

import asyncio
import csv
import io
import json
import threading
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app import audit
from app.config import ADMIN_AUDIT_FILE, BACKEND_DIR
from app.routers.operations import FEATURES_BY_KEY

router = APIRouter(prefix="/api/reports", tags=["reports"])

DATA_DIR = BACKEND_DIR / "app" / "data"
JOBS_DIR = DATA_DIR / "report_jobs"
JOBS_DIR.mkdir(parents=True, exist_ok=True)

INTERNAL_BASE = "http://127.0.0.1:8010"  # the localhost-only gateway instance
MAX_PAGES = 500  # 500 × 100 = 50k rows ceiling per job (safety)
PAGE_SIZE = 100


def _make_client(timeout: float) -> httpx.AsyncClient:
    """Overridable in tests (ASGI transport against the same app)."""
    return httpx.AsyncClient(timeout=timeout, base_url=INTERNAL_BASE)

DATE_KEYS = ("createdAt", "submittedAt", "connectedAt", "plantingDate",
             "savedAt", "uploadedAt", "timestamp", "at", "updatedAt", "date")

# ---------------------------------------------------------------------------
# Source catalog — the picker tree mirrors the navbar.
# ---------------------------------------------------------------------------

# (key, label, internal path, optional tabs)
_PERSONA_VIEWS = {
    "agriMarketSeller": [],
    "agri-vyapari": ["find-produce", "mandi-prices", "connections", "requirements"],
    "equipment-owner": ["booking-requests", "schedule", "equipment", "progress"],
    "farm-landlord": ["connections", "land-requests", "requirement-requests"],
    "farmer": ["ai-crop-plan", "ai-doctor", "book-vehicle", "mandi-prices", "connections",
               "crops", "produce", "rent-land", "rent-machinery", "vyapari-requirements"],
    "gurukul-instructor": ["academic-studio", "batches-questions", "course-builder"],
    "milk-vendor": ["bills-payments", "clients", "customer-passbook", "delivery-analytics",
                    "milk-rates", "monthly-billing", "punch-sheet", "todays-schedule"],
    "transporter": ["bilty", "booking-requests", "load-board", "live-trips", "connections",
                    "trip-pnl", "vehicles-drivers"],
    "women-hub": ["home-enterprise-income", "kitchen-garden-planner", "business-management"],
}

_VIEW_LABELS = {
    "find-produce": "Find Produce", "mandi-prices": "Mandi Prices", "connections": "My Connections",
    "requirements": "Post Requirement", "booking-requests": "Booking Request", "schedule": "Equipment Schedule",
    "equipment": "My Equipment", "progress": "Progress Status", "land-requests": "Post Land Request",
    "requirement-requests": "Requirement Requests", "ai-crop-plan": "AI Crop Plan", "ai-doctor": "AI Doctor",
    "book-vehicle": "Book Vehicle", "crops": "My Crops", "produce": "My Produce", "rent-land": "Rent Land",
    "rent-machinery": "Rent Machinery", "vyapari-requirements": "Vyapari Requirements",
    "academic-studio": "Academic Studio", "batches-questions": "Batches & Questions", "course-builder": "Course Builder",
    "bills-payments": "Bills & Payments", "clients": "Clients", "customer-passbook": "Customer Passbook",
    "delivery-analytics": "Delivery Analytics", "milk-rates": "Milk and Rates", "monthly-billing": "Monthly Billing and Pay",
    "punch-sheet": "Punch Sheet", "todays-schedule": "Todays Schedule", "bilty": "Bilty",
    "load-board": "Load Board", "live-trips": "Live Trips", "trip-pnl": "Trip P&L", "vehicles-drivers": "Vehicles and Drivers",
    "home-enterprise-income": "Home Enterprise Income", "kitchen-garden-planner": "Kitchen Garden Planner",
    "business-management": "My Business & Management",
}

_COMMON_VIEWS = {
    "ads-promotions": None, "agri-market": ["products", "orders"],
    "agriculture-news-audio": None, "ai-analysis": None, "ai-crop-scanner": None,
    "climate": None, "coins-rewards": ["balances", "ledger"], "courses": ["courses", "enrollments"],
    "government-schemes": ["schemes", "applications"], "invite-earn": ["referrals", "chains"],
    "my-diary": None, "my-land-records": None, "profit-loss": ["entries", "summaries"],
    "ratings-reviews": None, "saved-following": ["saved", "following"], "tree-plantation": None,
}

_COMMON_LABELS = {
    "ads-promotions": "Ads & Promotions", "agri-market": "Agri Market",
    "agriculture-news-audio": "News & Audio", "ai-analysis": "AI Analysis",
    "ai-crop-scanner": "AI Crop Scanner", "climate": "Climate",
    "coins-rewards": "Coins & Rewards", "courses": "Courses",
    "government-schemes": "Govt Schemes", "invite-earn": "Invite & Earn",
    "my-diary": "My Diary", "my-land-records": "My Land Records",
    "profit-loss": "Profit & Loss", "ratings-reviews": "Ratings & Reviews",
    "saved-following": "Saved & Following", "tree-plantation": "Tree Plantation",
}


def _sources() -> list[dict]:
    out = [
        {"key": "users", "group": "Modules", "label": "Users Directory",
         "paths": [{"path": "/api/users", "label": "Users"}]},
        {"key": "kyc-queue", "group": "Modules", "label": "KYC Queue",
         "paths": [{"path": "/api/kyc/queue", "label": "KYC Queue"}]},
    ]
    for slug, views in _PERSONA_VIEWS.items():
        for view in views:
            out.append({
                "key": f"{slug}/{view}", "group": "Personas",
                "label": _VIEW_LABELS.get(view, view), "persona": slug,
                "paths": [{"path": f"/api/personas/{slug}/{view}", "label": _VIEW_LABELS.get(view, view)}],
            })
    for view, tabs in _COMMON_VIEWS.items():
        label = _COMMON_LABELS[view]
        paths = [{"path": f"/api/common/{view}", "label": label}]
        source = {"key": f"common/{view}", "group": "Common Features", "label": label, "paths": paths}
        if tabs:
            source["tabs"] = [{"key": t, "label": t.replace("-", " ").title()} for t in tabs]
        out.append(source)
    for feature in FEATURES_BY_KEY.values():
        out.append({
            "key": f"ops/{feature.key}", "group": "Operations",
            "label": feature.title,
            "paths": [{"path": f"/api/operations/{feature.key}/rows", "label": feature.title}],
        })
    return out


def _source_by_key(key: str) -> dict | None:
    for s in _sources():
        if s["key"] == key:
            return s
    return None


# Pre-built report definitions (fixed filters; date range stays free).
PREBUILT = {
    "registrations-by-persona": {
        "label": "Registrations by persona",
        "source": {"key": "prebuilt/registrations", "group": "Pre-built", "label": "Registrations by persona",
                   "paths": [{"path": "/api/users", "label": "Users"}]},
        "groupBy": "primaryProfile",
    },
    "kyc-turnaround": {
        "label": "KYC turnaround",
        "source": {"key": "prebuilt/kyc-turnaround", "group": "Pre-built", "label": "KYC turnaround",
                   "paths": [{"path": "/api/kyc/queue", "label": "KYC Queue"}]},
        "turnaround": True,
    },
    "orders-summary": {
        "label": "Orders summary",
        "source": {"key": "prebuilt/orders", "group": "Pre-built", "label": "Orders summary",
                   "paths": [{"path": "/api/common/agri-market", "label": "Orders"}],
                  "tab": "orders"},
        "groupBy": "status",
    },
    "booking-summary": {
        "label": "Booking summary",
        "source": {"key": "prebuilt/bookings", "group": "Pre-built", "label": "Booking summary",
                   "paths": [
                       {"path": "/api/personas/equipment-owner/booking-requests", "label": "Equipment"},
                       {"path": "/api/personas/farmer/book-vehicle", "label": "Transport"},
                   ]},
        "groupBy": "_sourceLabel",
    },
    "coins-liability": {
        "label": "Coins liability",
        "source": {"key": "prebuilt/coins", "group": "Pre-built", "label": "Coins liability",
                   "paths": [{"path": "/api/common/coins-rewards", "label": "Balances"}],
                  "tab": "balances"},
    },
    "referral-payouts": {
        "label": "Referral payouts",
        "source": {"key": "prebuilt/referrals", "group": "Pre-built", "label": "Referral payouts",
                   "paths": [{"path": "/api/common/invite-earn", "label": "Referrals"}],
                  "tab": "referrals"},
        "filter": {"reward_status": "credited"},
    },
}


# ---------------------------------------------------------------------------
# Row fetching (shared by preview and jobs — identical output by construction)
# ---------------------------------------------------------------------------

def _normalize(payload, tab: str | None) -> list[dict]:
    if isinstance(payload, dict):
        if tab and isinstance(payload.get("tabsData"), dict):
            tab_data = payload["tabsData"].get(tab) or {}
            rows = tab_data.get("rows") or []
        else:
            rows = payload.get("rows") or payload.get("data") or []
        return [r for r in rows if isinstance(r, dict)]
    return []


def _detect_date_field(rows: list[dict]) -> str | None:
    for key in DATE_KEYS:
        if any(isinstance(r.get(key), str) and r.get(key) for r in rows[:20]):
            return key
    return None


def _parse_dt(value: str) -> datetime | None:
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return None


def _apply_date_filter(rows: list[dict], date_field: str | None, date_from: str, date_to: str) -> list[dict]:
    if not date_field or (not date_from and not date_to):
        return rows
    start = _parse_dt(date_from) if date_from else None
    end = (_parse_dt(date_to) + timedelta(days=1)) if date_to else None  # inclusive
    kept = []
    for r in rows:
        dt = _parse_dt(str(r.get(date_field) or ""))
        if dt is None:
            continue
        if start and dt < start:
            continue
        if end and dt >= end:
            continue
        kept.append(r)
    return kept


async def _fetch_all(client: httpx.AsyncClient, auth: str, source: dict,
                     params: dict, tab: str | None, date_from: str, date_to: str,
                     max_pages: int = MAX_PAGES) -> tuple[list[dict], str | None]:
    """Paginate every configured path and union the rows (with _sourceLabel)."""
    all_rows: list[dict] = []
    date_field: str | None = None
    for entry in source["paths"]:
        page = 1
        while page <= max_pages:
            query = {"page": page, "pageSize": PAGE_SIZE, **{k: v for k, v in params.items() if v not in (None, "")}}
            headers = {"Authorization": auth} if auth else {}
            resp = await client.get(entry["path"], params=query, headers=headers)
            if resp.status_code in (401, 403):
                raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
            if resp.status_code >= 400:
                raise HTTPException(status_code=502, detail=f"source {entry['path']} returned {resp.status_code}")
            payload = resp.json()
            if isinstance(payload, dict) and isinstance(payload.get("error"), dict):
                raise HTTPException(status_code=502, detail=payload["error"].get("message", "UPSTREAM_ERROR"))
            rows = _normalize(payload, tab if len(source["paths"]) == 1 else None)
            if date_field is None and rows:
                date_field = _detect_date_field(rows)
            for r in rows:
                r.setdefault("_sourceLabel", entry["label"])
            all_rows.extend(rows)
            if len(rows) < PAGE_SIZE:
                break
            page += 1
    all_rows = _apply_date_filter(all_rows, date_field, date_from, date_to)
    return all_rows, date_field


def _transform(prebuilt: dict, rows: list[dict]) -> list[dict]:
    if prebuilt.get("turnaround"):
        out = []
        for r in rows:
            submitted = _parse_dt(str(r.get("submittedAt") or ""))
            reviewed = _parse_dt(str(r.get("reviewedAt") or r.get("updatedAt") or ""))
            days = round((reviewed - submitted).total_seconds() / 86400, 1) if submitted and reviewed and reviewed >= submitted else None
            out.append({
                "docId": r.get("docId") or r.get("id"), "user": r.get("user", {}).get("name") if isinstance(r.get("user"), dict) else r.get("userName", ""),
                "docType": r.get("docType"), "status": r.get("status"),
                "submittedAt": r.get("submittedAt"), "turnaroundDays": days,
            })
        return out
    group_field = prebuilt.get("groupBy")
    if group_field:
        groups: dict[str, dict] = {}
        for r in rows:
            key = str(r.get(group_field) or "—")
            g = groups.setdefault(key, {group_field: key, "count": 0})
            g["count"] += 1
        return sorted(groups.values(), key=lambda g: g["count"], reverse=True)
    return rows


# ---------------------------------------------------------------------------
# Job store (file-backed, survives restarts)
# ---------------------------------------------------------------------------

_store_lock = threading.Lock()


def _job_path(job_id: str) -> Path:
    return JOBS_DIR / f"{job_id}.job.json"


def _read_job(job_id: str) -> dict | None:
    path = _job_path(job_id)
    if not path.exists():
        return None
    return json.loads(path.read_text())


def _write_job(job: dict) -> None:
    with _store_lock:
        _job_path(job["id"]).write_text(json.dumps(job, ensure_ascii=False, indent=1))


def _list_jobs() -> list[dict]:
    jobs = []
    for path in sorted(JOBS_DIR.glob("*.job.json"), reverse=True):
        try:
            jobs.append(json.loads(path.read_text()))
        except Exception:
            continue
    cutoff = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
    return [j for j in jobs if j.get("createdAt", "") >= cutoff]


async def _run_job(job_id: str) -> None:
    job = _read_job(job_id)
    if job is None:
        return
    job["status"] = "running"
    _write_job(job)
    try:
        async with _make_client(60.0) as client:
            rows, _ = await _fetch_all(
                client, job.get("authHeader", ""), job["source"], job.get("params", {}),
                job.get("tab"), job.get("dateFrom", ""), job.get("dateTo", ""),
            )
        if job.get("prebuilt"):
            rows = _transform(job["prebuilt"], rows)
        job["rowCount"] = len(rows)
        out_path = JOBS_DIR / f"{job_id}.{job['format']}"
        if job["format"] == "csv":
            columns = job.get("columns") or (list(rows[0].keys()) if rows else [])
            buffer = io.StringIO()
            writer = csv.DictWriter(buffer, fieldnames=columns, extrasaction="ignore")
            writer.writeheader()
            for r in rows:
                writer.writerow({k: _cell(r.get(k)) for k in columns})
            out_path.write_text(buffer.getvalue())
        else:
            out_path.write_text(json.dumps(rows, ensure_ascii=False, indent=1))
        job["status"] = "ready"
        job["file"] = out_path.name
    except Exception as exc:  # noqa: BLE001 — job failures must be captured, not raised
        job["status"] = "failed"
        job["error"] = str(exc)[:300]
    job["finishedAt"] = datetime.now(timezone.utc).isoformat()
    _write_job(job)


def _cell(value) -> str:
    if value is None:
        return ""
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False)
    return str(value)


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------

@router.get("/sources")
async def report_sources():
    return {"sources": _sources(), "prebuilt": [
        {"key": key, "label": spec["label"]} for key, spec in PREBUILT.items()
    ]}


class PreviewIn(BaseModel):
    sourceKey: str = ""
    params: dict[str, str] = {}
    tab: str | None = None
    dateFrom: str = ""
    dateTo: str = ""
    prebuilt: str = ""


@router.post("/preview")
async def preview(request: Request, body: PreviewIn):
    if body.prebuilt:
        spec = PREBUILT.get(body.prebuilt)
        if spec is None:
            raise HTTPException(status_code=404, detail=f"unknown prebuilt report '{body.prebuilt}'")
        source = spec["source"]
        params = dict(spec.get("filter", {}))
        tab = source.get("tab")
    else:
        source = _source_by_key(body.sourceKey)
        if source is None:
            raise HTTPException(status_code=404, detail=f"unknown source '{body.sourceKey}'")
        params = dict(body.params)
        tab = body.tab
    auth = request.headers.get("authorization", "")
    async with _make_client(30.0) as client:
        rows, date_field = await _fetch_all(
            client, auth, source, params, tab, body.dateFrom, body.dateTo, max_pages=1,
        )
    if body.prebuilt:
        rows = _transform(PREBUILT[body.prebuilt], rows)
    columns = list(rows[0].keys()) if rows else []
    return {
        "columns": columns,
        "rows": rows[:50],
        "total": len(rows),
        "dateField": date_field,
    }


class JobIn(BaseModel):
    sourceKey: str = ""
    params: dict[str, str] = {}
    tab: str | None = None
    dateFrom: str = ""
    dateTo: str = ""
    prebuilt: str = ""
    format: str = Field(pattern="^(csv|json)$")
    reason: str = Field(min_length=3)
    columns: list[str] = []
    email: str = ""


@router.post("/jobs", status_code=201)
async def create_job(request: Request, body: JobIn):
    if body.prebuilt:
        spec = PREBUILT.get(body.prebuilt)
        if spec is None:
            raise HTTPException(status_code=404, detail=f"unknown prebuilt report '{body.prebuilt}'")
        source = spec["source"]
        params = dict(spec.get("filter", {}))
        tab = source.get("tab")
        prebuilt_snapshot = {"groupBy": spec.get("groupBy"), "turnaround": spec.get("turnaround", False)}
    else:
        source = _source_by_key(body.sourceKey)
        if source is None:
            raise HTTPException(status_code=404, detail=f"unknown source '{body.sourceKey}'")
        params = dict(body.params)
        tab = body.tab
        prebuilt_snapshot = None

    job = {
        "id": uuid.uuid4().hex[:12],
        "source": source,
        "sourceKey": body.sourceKey or body.prebuilt,
        "sourceLabel": source["label"],
        "params": params,
        "tab": tab,
        "dateFrom": body.dateFrom,
        "dateTo": body.dateTo,
        "format": body.format,
        "columns": body.columns,
        "reason": body.reason.strip(),
        "email": body.email.strip(),  # recorded only — no mail server configured
        "prebuilt": prebuilt_snapshot,
        "status": "queued",
        "rowCount": None,
        "operator": "superadmin",
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "authHeader": request.headers.get("authorization", ""),
        "ip": request.client.host if request.client else None,
    }
    _write_job(job)
    asyncio.create_task(_run_job(job["id"]))
    audit.record(
        module="reports",
        target=job["sourceKey"],
        action=f"export_{body.format}",
        reason=f"{body.reason.strip()} | filters={json.dumps(params, ensure_ascii=False)} tab={tab or '-'} range={body.dateFrom or '…'}→{body.dateTo or '…'}",
        ip=job["ip"],
    )
    return {"job": _public_job(job)}


@router.get("/jobs")
async def list_jobs():
    return {"jobs": [_public_job(j) for j in _list_jobs()]}


@router.delete("/jobs/{job_id}", status_code=204)
async def delete_job(job_id: str):
    job = _read_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="job not found")
    for suffix in ("csv", "json"):
        (JOBS_DIR / f"{job_id}.{suffix}").unlink(missing_ok=True)
    _job_path(job_id).unlink(missing_ok=True)


@router.get("/jobs/{job_id}/download")
async def download_job(job_id: str):
    job = _read_job(job_id)
    if job is None or job.get("status") != "ready" or not job.get("file"):
        raise HTTPException(status_code=404, detail="job not ready")
    path = JOBS_DIR / job["file"]
    if not path.exists():
        raise HTTPException(status_code=404, detail="export file missing")
    media = "text/csv" if job["format"] == "csv" else "application/json"
    return FileResponse(path, media_type=media, filename=f"report-{job['sourceKey'].replace('/', '-')}-{job_id}.{job['format']}")


def _public_job(job: dict) -> dict:
    return {k: v for k, v in job.items() if k != "authHeader"}
