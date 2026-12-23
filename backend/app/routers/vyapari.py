"""Module 04.02 — Agri Vyapari persona: overview + 4 doc-defined feature views.

Rows are proxied from the upstream admin endpoints (including the new
`/v1/admin/vyapari/*` surface). KPIs are computed from the fetched rows
(doc-defined: searches 30d, zero-result searches, movers, status buckets).
Mutations go through the audited operations engine (`ops/*` registry keys).
"""

import asyncio
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Query, Request

from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api/personas/agri-vyapari", tags=["vyapari"])

VYAPARI_PROFILES = {"broker", "agrivyapari", "agri_vyapari", "vyapari"}
_OPEN_DEMAND = {"open", "applicationsreceived"}
_FULFILLED_DEMAND = {"fulfilled", "closed", "matched"}


def _now():
    return datetime.now(timezone.utc)


def _parse_dt(value) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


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
    """Page through every upstream result so search/filters cover the full dataset."""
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
    try:
        return datetime.fromisoformat(value.strip()[:10]).replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _in_date_range(row_time, date_from: str = "", date_to: str = "") -> bool:
    if not date_from and not date_to:
        return True
    dt = _parse_day(row_time)
    if dt is None:
        return False
    start, end = _parse_day(date_from), _parse_day(date_to)
    if start and dt < start:
        return False
    if end and dt > end:
        return False
    return True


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


def _lot_region_text(lot: dict) -> str:
    parts = [str(lot.get("state") or ""), str(lot.get("district") or "")]
    loc = lot.get("location")
    if isinstance(loc, dict):
        parts.extend(str(loc.get(k) or "") for k in ("village", "district", "state"))
    elif loc:
        parts.append(str(loc))
    return " ".join(parts).lower()


def _lot_location(lot: dict) -> str:
    parts: list[str] = []
    village = str(lot.get("village") or "").strip()
    if village:
        parts.append(village)
    loc = lot.get("location")
    candidates = (loc.get("village"), loc.get("district"), loc.get("state")) if isinstance(loc, dict) else ((loc,) if loc else ())
    for val in candidates:
        text = str(val or "").strip()
        if text and text.lower() not in {p.lower() for p in parts}:
            parts.append(text)
    return ", ".join(parts)


def _lot_qty(lot: dict):
    qty = lot.get("quantityQuintals")
    if qty is None:
        qty = lot.get("quantityQuintal") if lot.get("quantityQuintal") is not None else lot.get("quantity")
    return qty


def _lot_rate(lot: dict):
    rate = lot.get("expectedRate")
    return rate if rate is not None else lot.get("expectedPricePerQuintal")


def _matches_search(search: dict, lot: dict) -> bool:
    if str(lot.get("status") or "open").lower() != "open":
        return False
    if search.get("searcherId") and str(lot.get("farmerId") or "") == str(search.get("searcherId")):
        return False
    crop = str(search.get("crop") or "").strip().lower()
    if crop and crop not in str(lot.get("crop") or "").lower():
        return False
    state = str(search.get("state") or "").strip().lower()
    if state and state not in _lot_region_text(lot):
        return False
    rate = _lot_rate(lot)
    rate_num = float(rate) if isinstance(rate, (int, float)) else 0.0
    min_rate, max_rate = search.get("minRate"), search.get("maxRate")
    if isinstance(min_rate, (int, float)) and rate_num < min_rate:
        return False
    if isinstance(max_rate, (int, float)) and rate_num > max_rate:
        return False
    min_qty = search.get("minQty")
    if isinstance(min_qty, (int, float)):
        qty = _lot_qty(lot)
        qty_num = float(qty) if isinstance(qty, (int, float)) else 0.0
        if qty_num < min_qty:
            return False
    return True


def _lot_brief(lot: dict, users: dict[str, dict]) -> dict:
    farmer = users.get(str(lot.get("farmerId") or "")) or {}
    photos = lot.get("photos")
    if not isinstance(photos, list):
        photos = [photos] if photos else []
    return {
        "id": lot.get("id"),
        "crop": lot.get("crop") or "",
        "variety": lot.get("variety") or "",
        "grade": lot.get("grade") or "",
        "quantityQuintals": _lot_qty(lot),
        "expectedRate": _lot_rate(lot),
        "harvestDate": lot.get("harvestDate") or "",
        "locationLabel": _lot_location(lot),
        "status": lot.get("status") or "open",
        "photos": [p for p in photos if p],
        "farmerName": farmer.get("name") or lot.get("farmerName") or "",
    }


def _price_range_label(search: dict) -> str:
    lo, hi = search.get("minRate"), search.get("maxRate")
    has_lo = isinstance(lo, (int, float))
    has_hi = isinstance(hi, (int, float))
    if has_lo and has_hi:
        return f"₹{lo:,.0f} – ₹{hi:,.0f}/q"
    if has_lo:
        return f"From ₹{lo:,.0f}/q"
    if has_hi:
        return f"Up to ₹{hi:,.0f}/q"
    return "Any price"


@router.get("/overview")
async def overview(request: Request):
    client = get_http(request)
    headers = pass_through_headers(request)

    users_payload = await _get(client, headers, "/v1/admin/users", page=1, pageSize=100)
    users = _rows(users_payload)
    vyaparis = [u for u in users if str(u.get("primaryProfile") or u.get("activeProfile") or "").lower() in VYAPARI_PROFILES]

    requirements = await _get(client, headers, "/v1/admin/vyapari/requirements", page=1, pageSize=200)
    req_rows = _rows(requirements)
    searches = await _get(client, headers, "/v1/admin/vyapari/produce-searches", days=30, page=1, pageSize=200)
    search_rows = _rows(searches)
    connections = await _get(client, headers, "/v1/admin/vyapari/connections", page=1, pageSize=200)
    conn_rows = _rows(connections)

    return {
        "kpis": {
            "totalVyaparis": len(vyaparis),
            "activeThisWeek": sum(1 for u in vyaparis if _in_last_days(u.get("updatedAt") or u.get("lastLoginAt") or u.get("createdAt"), 7)),
            "requirements30d": sum(1 for r in req_rows if _in_last_days(r.get("createdAt"), 30)),
            "connections30d": sum(1 for r in conn_rows if _in_last_days(r.get("connectedAt"), 30)),
            "searches30d": len(search_rows),
        },
        "recentRequirements": req_rows[:5],
        "recentSearches": search_rows[:5],
        "recentConnections": conn_rows[:5],
    }


@router.get("/find-produce")
async def find_produce(
    request: Request,
    crop: str = "",
    state: str = "",
    zeroResult: str = "",
    days: int = Query(0, ge=0),
    date_from: str = "",
    date_to: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    fetched_all, wide, users, lots_payload = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/vyapari/produce-searches", {"crop": crop, "zeroResult": zeroResult, "days": days}),
        _fetch_all_pages(client, headers, "/v1/admin/vyapari/produce-searches", {"days": 30}),
        _user_directory(client, headers),
        _get(client, headers, "/v1/admin/lots", page=1, pageSize=100),
    )

    def enrich(r: dict) -> dict:
        uid = str(r.get("searcherId") or "")
        u = users.get(uid) or {}
        matches = [_lot_brief(lot, users) for lot in lots_payload_rows if _matches_search(r, lot)]
        min_qty = r.get("minQty")
        return {
            **r,
            "cropLabel": str(r.get("crop") or "").strip() or "All crops",
            "priceRangeLabel": _price_range_label(r),
            "qtyLabel": f"{min_qty:g} q" if isinstance(min_qty, (int, float)) else "Any qty",
            "currentMatchCount": len(matches),
            "matchedLots": matches[:5],
            "_user": {
                "id": uid,
                "name": u.get("name") or r.get("searcherName") or "",
                "phone": u.get("phone") or "",
                "persona": r.get("searcherPersona") or u.get("primaryProfile") or u.get("activeProfile") or "",
            },
        }

    lots_payload_rows = _rows(lots_payload)
    fetched = fetched_all
    if crop:
        fetched = [r for r in fetched if crop.lower() in str(r.get("crop") or "").lower()]
    if state:
        fetched = [r for r in fetched if state.lower() in str(r.get("state") or "").lower()]
    if zeroResult in ("true", "1"):
        fetched = [r for r in fetched if not r.get("resultCount")]
    elif zeroResult in ("false", "0"):
        fetched = [r for r in fetched if r.get("resultCount")]
    if date_from or date_to:
        fetched = [r for r in fetched if _in_date_range(r.get("at") or r.get("createdAt"), date_from, date_to)]

    rows = [enrich(r) for r in fetched]
    crop_counts: dict[str, int] = {}
    for r in wide:
        key = str(r.get("crop") or "All crops")
        crop_counts[key] = crop_counts.get(key, 0) + 1
    top_crop = max(crop_counts, key=crop_counts.get) if crop_counts else None
    crops = sorted({str(r.get("crop")).strip() for r in wide if str(r.get("crop") or "").strip()})
    states = sorted({str(r.get("state")).strip() for r in wide if str(r.get("state") or "").strip()})
    return {
        "kpis": {
            "searches30d": len(wide),
            "uniqueSearchers": len({str(r.get("searcherId") or r.get("searcherName")) for r in wide if r.get("searcherId") or r.get("searcherName")}),
            "topCrop": top_crop,
            "zeroResult": sum(1 for r in wide if not r.get("resultCount")),
        },
        "rows": rows,
        "total": len(fetched),
        "page": page,
        "pageSize": pageSize,
        "cropOptions": [{"value": c, "label": c} for c in crops],
        "stateOptions": [{"value": s, "label": s} for s in states],
    }


@router.get("/mandi-prices")
async def mandi_prices(request: Request, crop: str = "", status: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    rows, wide = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/mandi/rates", {"crop": crop, "status": status}),
        _fetch_all_pages(client, headers, "/v1/admin/mandi/rates"),
    )
    if crop:
        rows = [r for r in rows if crop.lower() in str(r.get("crop") or "").lower()]
    if status:
        rows = [r for r in rows if str(r.get("status") or "").lower() == status.lower()]
    crops = sorted({str(r.get("crop")) for r in wide if r.get("crop")})
    mandis = {str(r.get("mandi")) for r in wide if r.get("mandi")}
    updates_7d = [r for r in wide if _in_last_days(r.get("updatedAt") or r.get("date"), 7)]
    # Biggest 7-day mover by modalPrice vs the previous recorded price for the crop.
    by_crop: dict[str, list[dict]] = {}
    for r in wide:
        by_crop.setdefault(str(r.get("crop") or "—"), []).append(r)
    mover, mover_pct = None, 0.0
    for c, rs in by_crop.items():
        priced = sorted((r for r in rs if isinstance(r.get("modalPrice"), (int, float))), key=lambda r: str(r.get("date") or r.get("updatedAt") or ""))
        if len(priced) >= 2:
            first, last = priced[0]["modalPrice"], priced[-1]["modalPrice"]
            if first:
                pct = (last - first) / first * 100
                if abs(pct) > abs(mover_pct):
                    mover, mover_pct = c, pct
    return {
        "kpis": {
            "cropsTracked": len(crops),
            "mandisCovered": len(mandis),
            "updates7d": len(updates_7d),
            "mover": mover,
            "moverPct": round(mover_pct, 1),
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
        "cropOptions": [{"value": c, "label": c} for c in crops],
    }


@router.get("/connections")
async def connections(request: Request, persona: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    rows, wide = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/vyapari/connections", {"persona": persona}),
        _fetch_all_pages(client, headers, "/v1/admin/vyapari/connections"),
    )
    if persona:
        rows = [r for r in rows if str(r.get("targetPersona") or "").lower() == persona.lower()]
    persona_counts: dict[str, int] = {}
    for r in wide:
        key = str(r.get("targetPersona") or "—")
        persona_counts[key] = persona_counts.get(key, 0) + 1
    connected_counts: dict[str, int] = {}
    for r in wide:
        key = str(r.get("followerName") or r.get("followerId") or "—")
        connected_counts[key] = connected_counts.get(key, 0) + 1
    most_connected = max(connected_counts, key=connected_counts.get) if connected_counts else None
    return {
        "kpis": {
            "total": len(wide),
            "new30d": sum(1 for r in wide if _in_last_days(r.get("connectedAt"), 30)),
            "byPersona": persona_counts,
            "mostConnected": most_connected,
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
    }


@router.get("/requirements")
async def requirements(
    request: Request,
    status: str = "",
    crop: str = "",
    region: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    params = {"status": status, "crop": crop, "region": region}
    rows, wide = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/vyapari/requirements", params),
        _fetch_all_pages(client, headers, "/v1/admin/vyapari/requirements"),
    )
    if crop:
        rows = [r for r in rows if crop.lower() in str(r.get("crop") or "").lower()]
    if region:
        rows = [r for r in rows if region.lower() in str(r.get("district") or r.get("region") or "").lower()]
    if status:
        rows = [r for r in rows if str(r.get("status") or "").lower() == status.lower()]
    regions = sorted({str(r.get("district") or r.get("region") or "").strip() for r in wide if str(r.get("district") or r.get("region") or "").strip()})
    crops = sorted({str(r.get("crop") or "").strip() for r in wide if str(r.get("crop") or "").strip()})
    return {
        "kpis": {
            "open": sum(1 for r in wide if str(r.get("status", "")).lower() in _OPEN_DEMAND),
            "matched": sum(1 for r in wide if str(r.get("status", "")).lower() == "matched"),
            "fulfilled": sum(1 for r in wide if str(r.get("status", "")).lower() in _FULFILLED_DEMAND),
            "expired": sum(1 for r in wide if str(r.get("status", "")).lower() in ("expired", "rejected", "closed")),
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
        "cropOptions": [{"value": c, "label": c} for c in crops],
        "regionOptions": [{"value": r, "label": r} for r in regions],
    }
