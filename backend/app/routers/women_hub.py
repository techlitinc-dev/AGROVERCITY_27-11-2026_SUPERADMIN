"""Module 04.09 — Women Hub persona: overview + 3 doc-defined feature views.

Income months, garden plans/crops, and the business khata (three ledger tabs
from one customers+records collection) via the new /v1/admin/women-hub/*
surface. KPIs per doc/04-personas/04-09-women-hub.md.
"""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Query, Request

from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api/personas/women-hub", tags=["women-hub"])

WOMEN_PROFILES = {"womenhub", "women_hub", "woman", "women"}
_GROWING_STAGES = {"sowing", "sprout", "vegetative", "flowering"}


def _now():
    return datetime.now(timezone.utc)


def _parse_dt(value) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def _in_last_days(row_time, days: int) -> bool:
    dt = _parse_dt(row_time)
    if dt is None:
        return False
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt >= _now() - timedelta(days=days)


async def _get(client, headers, path, **params):
    resp = await client.request("GET", path, headers=headers, params=params)
    if resp.status_code in (401, 403):
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    if resp.status_code >= 400:
        raise HTTPException(status_code=502, detail=f"upstream {path} returned {resp.status_code}")
    payload = resp.json()
    if isinstance(payload, dict) and isinstance(payload.get("error"), dict):
        raise HTTPException(status_code=502, detail=payload["error"].get("message", "UPSTREAM_ERROR"))
    return payload


def _rows(payload) -> list[dict]:
    data = payload.get("data") or payload.get("items") or [] if isinstance(payload, dict) else []
    return [r for r in data if isinstance(r, dict)]


@router.get("/overview")
async def overview(request: Request):
    client = get_http(request)
    headers = pass_through_headers(request)

    users_payload = await _get(client, headers, "/v1/admin/users", page=1, pageSize=100)
    users = _rows(users_payload)
    women = [u for u in users if str(u.get("primaryProfile") or u.get("activeProfile") or "").lower() in WOMEN_PROFILES]

    income = _rows(await _get(client, headers, "/v1/admin/women-hub/income", page=1, pageSize=100))
    gardens = _rows(await _get(client, headers, "/v1/admin/women-hub/gardens", page=1, pageSize=100))
    ledgers = await _get(client, headers, "/v1/admin/women-hub/ledgers", page=1, pageSize=100)

    income_30d = [r for r in income if _in_last_days(r.get("updatedAt") or r.get("createdAt"), 30)]
    ledger_rows = (ledgers.get("tabsData") or {}).get("pnl", {}).get("rows") or []

    return {
        "kpis": {
            "totalWomen": len(women),
            "activeEnterprises": len({str(r.get("ownerUid")) for r in income if r.get("ownerUid")}),
            "income30d": round(sum(float(r.get("revenuePaisa") or 0) for r in income_30d) / 100, 0),
            "gardensActive": sum(1 for g in gardens if str(g.get("stage", "")).lower() in _GROWING_STAGES),
            "ledgerEntries30d": sum(1 for r in ledger_rows if _in_last_days(r.get("updatedAt"), 30)),
        },
        "recentIncome": income[:5],
        "recentGardens": gardens[:5],
    }


@router.get("/home-enterprise-income")
async def home_enterprise_income(request: Request, month: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/women-hub/income", month=month, page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/women-hub/income", page=1, pageSize=100))
    wide_30d = [r for r in wide if _in_last_days(r.get("updatedAt") or r.get("createdAt"), 30)]
    by_cat: dict[str, float] = {}
    for r in wide_30d:
        key = str(r.get("category") or r.get("enterpriseName") or "—")
        by_cat[key] = by_cat.get(key, 0.0) + float(r.get("revenuePaisa") or 0)
    top_cat = max(by_cat, key=by_cat.get) if by_cat else None
    total_30d = sum(float(r.get("revenuePaisa") or 0) for r in wide_30d)
    owners = {str(r.get("ownerUid")) for r in wide_30d if r.get("ownerUid")}
    return {
        "kpis": {
            "entries30d": len(wide_30d),
            "totalIncome30d": round(total_30d / 100, 0),
            "avgPerUser": round(total_30d / 100 / len(owners)) if owners else 0,
            "topCategory": top_cat,
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/kitchen-garden-planner")
async def kitchen_garden_planner(request: Request, stage: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/women-hub/gardens", stage=stage, page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/women-hub/gardens", page=1, pageSize=100))
    item_counts: dict[str, int] = {}
    for g in wide:
        key = str(g.get("name") or "—")
        item_counts[key] = item_counts.get(key, 0) + 1
    top_item = max(item_counts, key=item_counts.get) if item_counts else None
    return {
        "kpis": {
            "planned": len(wide),
            "active": sum(1 for g in wide if str(g.get("stage", "")).lower() in _GROWING_STAGES),
            "harvestsLogged": sum(1 for g in wide if g.get("stage") == "harvest"),
            "topItem": top_item,
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/business-management")
async def business_management(request: Request, page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/women-hub/ledgers", page=page, pageSize=pageSize)
    tabs = payload.get("tabsData") or {}
    pnl_rows = tabs.get("pnl", {}).get("rows") or []
    payments = tabs.get("payments", {}).get("rows") or []
    return {
        "kpis": {
            "ledgersActive": len(pnl_rows),
            "pnlEntries30d": sum(1 for r in pnl_rows if _in_last_days(r.get("updatedAt"), 30)),
            "outstanding": round(sum(float(r.get("remainingPaisa") or 0) for r in pnl_rows) / 100, 0),
            "cashPayments30d": round(sum(float(r.get("amountPaisa") or 0) for r in payments if _in_last_days(r.get("createdAt") or r.get("date"), 30)) / 100, 0),
        },
        "rows": pnl_rows,
        "total": payload.get("total", len(pnl_rows)),
        "page": page,
        "pageSize": pageSize,
        "tabsData": tabs,
    }


# ---------------------------------------------------------------------------
# G18 — businesses & enquiries directory (read-only)
# ---------------------------------------------------------------------------


def _relay_error(resp) -> HTTPException:
    """D10: upstream client errors keep their status + safe message; only
    upstream 5xx becomes 502 (mirrors operations.py)."""
    if resp.status_code == 401:
        return HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    detail = f"upstream returned {resp.status_code}"
    try:
        err = resp.json().get("error", {})
        if isinstance(err, dict):
            detail = err.get("message") or detail
    except Exception:
        pass
    if 400 <= resp.status_code < 500:
        return HTTPException(status_code=resp.status_code, detail=str(detail)[:300])
    return HTTPException(status_code=502, detail=str(detail)[:300])


async def _get_or_relay(client, headers, path, **params):
    resp = await client.request("GET", path, headers=headers, params=params)
    if resp.status_code >= 400:
        raise _relay_error(resp)
    payload = resp.json()
    if isinstance(payload, dict) and isinstance(payload.get("error"), dict):
        raise HTTPException(status_code=502, detail=payload["error"].get("message", "UPSTREAM_ERROR"))
    return payload


@router.get("/businesses")
async def businesses_directory(
    request: Request,
    q: str = "",
    status: str = "",
    category: str = "",
    district: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get_or_relay(
        client, headers, "/v1/admin/women-hub/businesses",
        q=q, status=status, category=category, district=district,
        page=page, pageSize=min(pageSize, 100),
    )
    rows = _rows(payload)
    wide = _rows(await _get_or_relay(client, headers, "/v1/admin/women-hub/businesses", page=1, pageSize=100))
    return {
        "kpis": {
            "businesses": len(wide),
            "active": sum(1 for r in wide if r.get("status") == "active"),
            "paused": sum(1 for r in wide if r.get("status") == "paused"),
            "enquiries": sum(int(r.get("enquiryCount") or 0) for r in wide),
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/businesses/{business_id}")
async def business_directory_detail(request: Request, business_id: str):
    client = get_http(request)
    headers = pass_through_headers(request)
    return await _get_or_relay(client, headers, f"/v1/admin/women-hub/businesses/{business_id}")


@router.get("/enquiries")
async def enquiries_directory(
    request: Request,
    q: str = "",
    status: str = "",
    businessId: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get_or_relay(
        client, headers, "/v1/admin/women-hub/enquiries",
        q=q, status=status, businessId=businessId,
        page=page, pageSize=min(pageSize, 100),
    )
    rows = _rows(payload)
    wide = _rows(await _get_or_relay(client, headers, "/v1/admin/women-hub/enquiries", page=1, pageSize=100))
    return {
        "kpis": {
            "enquiries": len(wide),
            "pending": sum(1 for r in wide if (r.get("status") or "pending") == "pending"),
            "responded": sum(1 for r in wide if r.get("status") == "responded"),
            "responded30d": sum(1 for r in wide if _in_last_days(r.get("respondedAt"), 30)),
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }
