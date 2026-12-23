"""Module 04.09 — Women Hub persona: overview + 3 doc-defined feature views.

Income months, garden plans/crops, and the business khata (three ledger tabs
from one customers+records collection) via the new /v1/admin/women-hub/*
surface. KPIs per doc/04-personas/04-09-women-hub.md.
"""

import asyncio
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


def _parse_day(value) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    raw = value.strip()
    if len(raw) == 7 and raw[4] == "-":
        raw = f"{raw}-01"
    try:
        dt = datetime.fromisoformat(raw[:10])
        return dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _in_date_range(row_time, date_from: str = "", date_to: str = "") -> bool:
    if not date_from and not date_to:
        return True
    dt = _parse_day(row_time)
    if dt is None:
        return False
    start = _parse_day(date_from)
    end = _parse_day(date_to)
    if start and dt < start:
        return False
    if end and dt > end:
        return False
    return True


def _window(range_key: str, date_from: str, date_to: str) -> tuple[str, str]:
    if date_from or date_to:
        return date_from, date_to
    days = {"today": 1, "7d": 7, "30d": 30, "90d": 90}.get(range_key)
    if not days:
        return "", ""
    end = _now().date()
    start = end - timedelta(days=days - 1)
    return start.isoformat(), end.isoformat()


def _enrich_user(row: dict, users: dict[str, dict]) -> dict:
    uid = str(row.get("ownerUid") or "")
    u = users.get(uid) or {}
    return {
        **row,
        "_user": {
            "id": uid,
            "name": u.get("name") or "",
            "phone": u.get("phone") or "",
            "persona": u.get("primaryProfile") or u.get("activeProfile") or "womenHub",
        },
    }


async def _user_directory(client, headers) -> dict[str, dict]:
    users: dict[str, dict] = {}
    for page in range(1, 11):
        payload = await _get(client, headers, "/v1/admin/users", page=page, pageSize=100)
        batch = _rows(payload)
        for u in batch:
            if u.get("id"):
                users[str(u["id"])] = u
        if not batch or len(batch) < 100:
            break
    return users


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


async def _fetch_all_pages(client, headers, path: str, params: dict | None = None, max_pages: int = 20) -> list[dict]:
    """Page through every upstream result so search/filters cover the full dataset.

    pageSize stays at 200 — the upstream women-hub endpoints validate le=200."""
    rows: list[dict] = []
    base = {k: v for k, v in (params or {}).items() if v not in (None, "")}
    page = 1
    while page <= max_pages:
        payload = await _get(client, headers, path, page=page, pageSize=200, **base)
        batch = _rows(payload)
        rows.extend(batch)
        total = payload.get("total") if isinstance(payload, dict) else None
        if not batch or (isinstance(total, int) and len(rows) >= total) or len(batch) < 200:
            break
        page += 1
    return rows


@router.get("/overview")
async def overview(request: Request, range: str = "30d", date_from: str = "", date_to: str = ""):
    client = get_http(request)
    headers = pass_through_headers(request)

    users_payload = await _get(client, headers, "/v1/admin/users", page=1, pageSize=100)
    users = _rows(users_payload)
    women = [u for u in users if str(u.get("primaryProfile") or u.get("activeProfile") or "").lower() in WOMEN_PROFILES]

    income = _rows(await _get(client, headers, "/v1/admin/women-hub/income", page=1, pageSize=100))
    gardens = _rows(await _get(client, headers, "/v1/admin/women-hub/gardens", page=1, pageSize=100))
    ledgers = await _get(client, headers, "/v1/admin/women-hub/ledgers", page=1, pageSize=100)

    is_default = range == "30d" and not date_from and not date_to
    start_day, end_day = _window(range, date_from, date_to)

    def in_window(ts) -> bool:
        if is_default:
            return _in_last_days(ts, 30)
        if not start_day and not end_day:
            return True
        return _in_date_range(ts, start_day, end_day)

    income_in_range = [r for r in income if in_window(r.get("updatedAt") or r.get("createdAt"))]
    recent_income = income if is_default else [r for r in income if in_window(r.get("updatedAt") or r.get("createdAt") or r.get("month"))]
    recent_gardens = gardens if is_default else [g for g in gardens if in_window(g.get("sownOn") or g.get("createdAt") or g.get("updatedAt"))]
    ledger_rows = (ledgers.get("tabsData") or {}).get("pnl", {}).get("rows") or []
    ledger_in_range = [r for r in ledger_rows if in_window(r.get("updatedAt"))]

    return {
        "kpis": {
            "totalWomen": len(women),
            "activeEnterprises": len({str(r.get("ownerUid")) for r in income_in_range if r.get("ownerUid")}),
            "income30d": round(sum(float(r.get("revenuePaisa") or 0) for r in income_in_range) / 100, 0),
            "gardensActive": sum(1 for g in gardens if str(g.get("stage", "")).lower() in _GROWING_STAGES),
            "ledgerEntries30d": len(ledger_in_range),
        },
        "recentIncome": recent_income[:5],
        "recentGardens": recent_gardens[:5],
        "window": {"start": start_day or None, "end": end_day or None, "range": range},
    }


@router.get("/home-enterprise-income")
async def home_enterprise_income(
    request: Request,
    month: str = "",
    category: str = "",
    date_from: str = "",
    date_to: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    fetched_raw, wide_raw, users = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/women-hub/income", {"month": month}),
        _fetch_all_pages(client, headers, "/v1/admin/women-hub/income"),
        _user_directory(client, headers),
    )
    fetched = [_enrich_user(r, users) for r in fetched_raw]
    if month:
        fetched = [r for r in fetched if str(r.get("month") or "") == month]
    if category:
        fetched = [r for r in fetched if str(r.get("category") or "").lower() == category.lower()]
    if date_from or date_to:
        fetched = [r for r in fetched if _in_date_range(r.get("updatedAt") or r.get("createdAt") or r.get("month"), date_from, date_to)]
    rows = fetched
    wide = [_enrich_user(r, users) for r in wide_raw]
    wide_30d = [r for r in wide if _in_last_days(r.get("updatedAt") or r.get("createdAt"), 30)]
    by_cat: dict[str, float] = {}
    for r in wide_30d:
        key = str(r.get("category") or r.get("enterpriseName") or "—")
        by_cat[key] = by_cat.get(key, 0.0) + float(r.get("revenuePaisa") or 0)
    top_cat = max(by_cat, key=by_cat.get) if by_cat else None
    total_30d = sum(float(r.get("revenuePaisa") or 0) for r in wide_30d)
    owners = {str(r.get("ownerUid")) for r in wide_30d if r.get("ownerUid")}
    cats = sorted({str(r.get("category")) for r in wide if r.get("category")})
    months = sorted({str(r.get("month")) for r in wide if r.get("month")}, reverse=True)
    return {
        "kpis": {
            "entries30d": len(wide_30d),
            "totalIncome30d": round(total_30d / 100, 0),
            "avgPerUser": round(total_30d / 100 / len(owners)) if owners else 0,
            "topCategory": top_cat,
        },
        "rows": rows,
        "total": len(fetched),
        "page": 1,
        "pageSize": len(rows) or 1,
        "categoryOptions": [{"value": c, "label": c} for c in cats],
        "monthOptions": [{"value": m, "label": m} for m in months],
    }


@router.get("/kitchen-garden-planner")
async def kitchen_garden_planner(
    request: Request,
    stage: str = "",
    item: str = "",
    season: str = "",
    date_from: str = "",
    date_to: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    fetched_raw, wide_raw, users = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/women-hub/gardens", {"stage": stage}),
        _fetch_all_pages(client, headers, "/v1/admin/women-hub/gardens"),
        _user_directory(client, headers),
    )
    fetched = [_enrich_user(g, users) for g in fetched_raw]
    if stage:
        fetched = [g for g in fetched if str(g.get("stage") or "").lower() == stage.lower()]
    if item:
        fetched = [g for g in fetched if str(g.get("name") or "").lower() == item.lower()]
    if season:
        fetched = [g for g in fetched if season.lower() in str(g.get("season") or "").lower()]
    if date_from or date_to:
        fetched = [g for g in fetched if _in_date_range(g.get("sownOn") or g.get("createdAt"), date_from, date_to)]
    rows = fetched
    wide = [_enrich_user(g, users) for g in wide_raw]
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
        "total": len(fetched),
        "page": 1,
        "pageSize": len(rows) or 1,
        "itemOptions": [{"value": k, "label": f"{k} ({v})"} for k, v in sorted(item_counts.items())],
    }


@router.get("/business-management")
async def business_management(
    request: Request,
    customer: str = "",
    sign: str = "",
    date_from: str = "",
    date_to: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/women-hub/ledgers", page=1, pageSize=200)
    raw_tabs = payload.get("tabsData") or {}
    all_pnl = raw_tabs.get("pnl", {}).get("rows") or []
    all_payments = raw_tabs.get("payments", {}).get("rows") or []

    def match_customer(r: dict) -> bool:
        return not customer or customer.strip().lower() in str(r.get("customer") or "").lower()

    pnl_rows = [r for r in all_pnl if match_customer(r) and _in_date_range(r.get("updatedAt"), date_from, date_to)]
    if sign == "profit":
        pnl_rows = [r for r in pnl_rows if float(r.get("profitPaisa") or 0) >= 0]
    elif sign == "loss":
        pnl_rows = [r for r in pnl_rows if float(r.get("profitPaisa") or 0) < 0]

    remaining_rows = sorted(pnl_rows, key=lambda s: float(s.get("remainingPaisa") or 0), reverse=True)

    payment_rows = [
        r for r in all_payments
        if match_customer(r) and _in_date_range(r.get("date") or r.get("createdAt"), date_from, date_to)
    ]

    tabs = {
        "pnl": {"rows": pnl_rows, "total": len(pnl_rows)},
        "remaining": {"rows": remaining_rows, "total": len(remaining_rows)},
        "payments": {"rows": payment_rows, "total": len(payment_rows)},
    }
    return {
        "kpis": {
            "ledgersActive": len(all_pnl),
            "pnlEntries30d": sum(1 for r in all_pnl if _in_last_days(r.get("updatedAt"), 30)),
            "outstanding": round(sum(float(r.get("remainingPaisa") or 0) for r in all_pnl) / 100, 0),
            "cashPayments30d": round(sum(float(r.get("amountPaisa") or 0) for r in all_payments if _in_last_days(r.get("createdAt") or r.get("date"), 30)) / 100, 0),
        },
        "rows": tabs["pnl"]["rows"],
        "total": len(pnl_rows),
        "page": 1,
        "pageSize": len(pnl_rows) or 1,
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
    date_from: str = "",
    date_to: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    # Forward only non-empty filters — the upstream validates these params and
    # rejects empty values with a 422.
    params = {k: v for k, v in {"q": q, "status": status, "category": category, "district": district}.items() if v}
    payload = await _get_or_relay(
        client, headers, "/v1/admin/women-hub/businesses",
        **params, page=1, pageSize=100,
    )
    fetched = _rows(payload)
    if date_from or date_to:
        fetched = [r for r in fetched if _in_date_range(r.get("createdAt"), date_from, date_to)]
    start = (page - 1) * pageSize
    rows = fetched[start:start + pageSize]
    wide = _rows(await _get_or_relay(client, headers, "/v1/admin/women-hub/businesses", page=1, pageSize=100))
    return {
        "kpis": {
            "businesses": len(wide),
            "active": sum(1 for r in wide if r.get("status") == "active"),
            "paused": sum(1 for r in wide if r.get("status") == "paused"),
            "enquiries": sum(int(r.get("enquiryCount") or 0) for r in wide),
        },
        "rows": rows,
        "total": len(fetched),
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
    date_from: str = "",
    date_to: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    # Forward only non-empty filters — the upstream validates these params and
    # rejects empty values with a 422.
    params = {k: v for k, v in {"q": q, "status": status, "businessId": businessId}.items() if v}
    payload = await _get_or_relay(
        client, headers, "/v1/admin/women-hub/enquiries",
        **params, page=1, pageSize=100,
    )
    fetched = _rows(payload)
    if date_from or date_to:
        fetched = [r for r in fetched if _in_date_range(r.get("createdAt"), date_from, date_to)]
    start = (page - 1) * pageSize
    rows = fetched[start:start + pageSize]
    wide = _rows(await _get_or_relay(client, headers, "/v1/admin/women-hub/enquiries", page=1, pageSize=100))
    return {
        "kpis": {
            "enquiries": len(wide),
            "pending": sum(1 for r in wide if (r.get("status") or "pending") == "pending"),
            "responded": sum(1 for r in wide if r.get("status") == "responded"),
            "responded30d": sum(1 for r in wide if _in_last_days(r.get("respondedAt"), 30)),
        },
        "rows": rows,
        "total": len(fetched),
        "page": page,
        "pageSize": pageSize,
    }
