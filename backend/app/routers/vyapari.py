"""Module 04.02 — Agri Vyapari persona: overview + 4 doc-defined feature views.

Rows are proxied from the upstream admin endpoints (including the new
`/v1/admin/vyapari/*` surface). KPIs are computed from the fetched rows
(doc-defined: searches 30d, zero-result searches, movers, status buckets).
Mutations go through the audited operations engine (`ops/*` registry keys).
"""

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


def _in_last_days(row_time, days: int) -> bool:
    dt = _parse_dt(row_time)
    if dt is None:
        return False
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt >= _now() - timedelta(days=days)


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
    zeroResult: str = "",
    days: int = Query(0, ge=0),
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(
        client, headers, "/v1/admin/vyapari/produce-searches",
        crop=crop, zeroResult=zeroResult, days=days, page=page, pageSize=pageSize,
    )
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/vyapari/produce-searches", days=30, page=1, pageSize=200))
    crop_counts: dict[str, int] = {}
    for r in wide:
        key = str(r.get("crop") or "—")
        crop_counts[key] = crop_counts.get(key, 0) + 1
    top_crop = max(crop_counts, key=crop_counts.get) if crop_counts else None
    return {
        "kpis": {
            "searches30d": len(wide),
            "uniqueSearchers": len({str(r.get("searcherId") or r.get("searcherName")) for r in wide if r.get("searcherId") or r.get("searcherName")}),
            "topCrop": top_crop,
            "zeroResult": sum(1 for r in wide if not r.get("resultCount")),
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/mandi-prices")
async def mandi_prices(request: Request, crop: str = "", status: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/mandi/rates", crop=crop, status=status, page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/mandi/rates", page=1, pageSize=200))
    crops = {str(r.get("crop")) for r in wide if r.get("crop")}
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
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/connections")
async def connections(request: Request, persona: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/vyapari/connections", persona=persona, page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/vyapari/connections", page=1, pageSize=200))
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
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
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
    payload = await _get(
        client, headers, "/v1/admin/vyapari/requirements",
        status=status, crop=crop, region=region, page=page, pageSize=pageSize,
    )
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/vyapari/requirements", page=1, pageSize=200))
    return {
        "kpis": {
            "open": sum(1 for r in wide if str(r.get("status", "")).lower() in _OPEN_DEMAND),
            "matched": sum(1 for r in wide if str(r.get("status", "")).lower() == "matched"),
            "fulfilled": sum(1 for r in wide if str(r.get("status", "")).lower() in _FULFILLED_DEMAND),
            "expired": sum(1 for r in wide if str(r.get("status", "")).lower() in ("expired", "rejected", "closed")),
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }
