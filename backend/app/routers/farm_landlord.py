"""Module 04.04 — Farm Landlord persona: overview + 3 doc-defined feature views.

Connections reuse the follows admin surface; land listings and lease requests
use the new /v1/admin/land/* + /v1/admin/vyapari/connections surfaces.
KPIs per doc/04-personas/04-04-farm-landlord.md; mutations via the ops engine.
"""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Query, Request

from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api/personas/farm-landlord", tags=["farm-landlord"])

LANDLORD_PROFILES = {"farmlandlord", "farm_landlord", "landlord"}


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
    landlords = [u for u in users if str(u.get("primaryProfile") or u.get("activeProfile") or "").lower() in LANDLORD_PROFILES]

    listings = _rows(await _get(client, headers, "/v1/admin/land/listings", page=1, pageSize=100))
    requests = _rows(await _get(client, headers, "/v1/admin/land/lease-requests", page=1, pageSize=100))
    connections = _rows(await _get(client, headers, "/v1/admin/vyapari/connections", page=1, pageSize=100))

    leased = sum(1 for r in listings if r.get("status") == "leased")
    fulfilled = sum(1 for r in requests if str(r.get("status", "")).lower() in ("accepted", "converted"))

    return {
        "kpis": {
            "totalLandlords": len(landlords),
            "landRequests30d": sum(1 for r in listings if _in_last_days(r.get("createdAt") or r.get("listedAt"), 30)),
            "requestsReceived30d": sum(1 for r in requests if _in_last_days(r.get("createdAt"), 30)),
            "connections30d": sum(1 for r in connections if _in_last_days(r.get("connectedAt"), 30)),
            "fulfilmentRate": round((fulfilled / len(requests)) * 100) if requests else 0,
        },
        "leasedCount": leased,
        "recentListings": listings[:5],
        "recentRequests": requests[:5],
    }


@router.get("/connections")
async def connections(request: Request, persona: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/vyapari/connections", persona=persona or "landlord", page=page, pageSize=min(pageSize, 100))
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/vyapari/connections", page=1, pageSize=100))
    by_persona: dict[str, int] = {}
    for r in wide:
        key = str(r.get("targetPersona") or "—")
        by_persona[key] = by_persona.get(key, 0) + 1
    connected: dict[str, int] = {}
    for r in wide:
        key = str(r.get("followerName") or r.get("followerId") or "—")
        connected[key] = connected.get(key, 0) + 1
    most = max(connected, key=connected.get) if connected else None
    return {
        "kpis": {
            "total": len(wide),
            "new30d": sum(1 for r in wide if _in_last_days(r.get("connectedAt"), 30)),
            "byPersona": by_persona,
            "mostConnected": most,
        },
        "rows": rows,
        "total": len(rows),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/land-requests")
async def land_requests(request: Request, status: str = "", region: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/land/listings", status=status, region=region, page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/land/listings", page=1, pageSize=100))
    return {
        "kpis": {
            "open": sum(1 for r in wide if r.get("status") == "open"),
            "matched": sum(1 for r in wide if r.get("status") == "matched"),
            "leased": sum(1 for r in wide if r.get("status") == "leased"),
            "expired": sum(1 for r in wide if r.get("status") in ("expired", "suspended", "rejected")),
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/requirement-requests")
async def requirement_requests(request: Request, status: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/land/lease-requests", status=status, page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/land/lease-requests", page=1, pageSize=100))
    return {
        "kpis": {
            "received30d": sum(1 for r in wide if _in_last_days(r.get("createdAt"), 30)),
            "accepted": sum(1 for r in wide if str(r.get("status", "")).lower() == "accepted"),
            "declined": sum(1 for r in wide if str(r.get("status", "")).lower() in ("declined", "rejected")),
            "pending": sum(1 for r in wide if str(r.get("status", "")).lower() in ("pending", "contacted")),
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }
