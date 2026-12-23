"""Module 04.08 — Transporter persona: overview + 7 doc-defined feature views.

Bookings/live-trips/bilty/connections reuse the existing admin surfaces;
vehicles/drivers/load-board/trip-P&L use the new /v1/admin/transport/* adds.
KPIs per doc/04-personas/04-08-transporter.md.
"""

from datetime import datetime, timedelta, timezone
import asyncio

from fastapi import APIRouter, HTTPException, Query, Request

from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api/personas/transporter", tags=["transporter"])

TRANSPORTER_PROFILES = {"transporter", "transport", "fleetowner", "fleet_owner"}
_LIVE = {"accepted", "enroute", "in_transit", "intransit"}
_DONE = {"delivered", "completed"}
_CANCELLED = {"cancelled", "rejected", "expired"}


def _now():
    return datetime.now(timezone.utc)


def _today():
    return _now().date().isoformat()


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


async def _fetch_all_pages(client, headers, path: str, params: dict | None = None, max_pages: int = 20) -> list[dict]:
    """Page through every upstream result so search/filters cover the full dataset.

    pageSize stays at 100 — the upstream transport endpoints validate le=100."""
    rows: list[dict] = []
    base = {k: v for k, v in (params or {}).items() if v not in (None, "")}
    page = 1
    while page <= max_pages:
        payload = await _get(client, headers, path, page=page, pageSize=100, **base)
        batch = _rows(payload)
        rows.extend(batch)
        total = payload.get("total") if isinstance(payload, dict) else None
        if not batch or (isinstance(total, int) and len(rows) >= total) or len(batch) < 100:
            break
        page += 1
    return rows


def _options(rows: list[dict], key: str) -> list[dict]:
    values = sorted({str(r.get(key) or "").strip() for r in rows if str(r.get(key) or "").strip()})
    return [{"value": v, "label": v} for v in values]


def _status(row) -> str:
    return str(row.get("status", "")).lower()


@router.get("/overview")
async def overview(request: Request):
    client = get_http(request)
    headers = pass_through_headers(request)

    users_payload = await _get(client, headers, "/v1/admin/users", page=1, pageSize=100)
    users = _rows(users_payload)
    transporters = [u for u in users if _status(u) and str(u.get("primaryProfile") or u.get("activeProfile") or "").lower() in TRANSPORTER_PROFILES]

    vehicles = _rows(await _get(client, headers, "/v1/admin/transport/vehicles", page=1, pageSize=100))
    drivers = _rows(await _get(client, headers, "/v1/admin/transport/drivers", page=1, pageSize=100))
    bookings = _rows(await _get(client, headers, "/v1/admin/transport/bookings", page=1, pageSize=100))
    trips_30d = [b for b in bookings if _in_last_days(b.get("createdAt"), 30)]
    live = [b for b in bookings if _status(b) in _LIVE]

    return {
        "kpis": {
            "totalTransporters": len(transporters),
            "vehiclesDrivers": len(vehicles) + len(drivers),
            "trips30d": len(trips_30d),
            "liveTripsNow": len(live),
            "pendingRequests": sum(1 for b in bookings if _status(b) in ("requested", "pending")),
            "tripRevenue30d": round(sum(float(b.get("fare") or 0) for b in trips_30d), 0),
        },
        "recentBookings": bookings[:5],
    }


@router.get("/bilty")
async def bilty(request: Request, status: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    bookings = await _fetch_all_pages(client, headers, "/v1/admin/transport/bookings")
    rows = []
    for b in bookings:
        wb = b.get("weighbridgeSlip") or {}
        rows.append({
            **b,
            "biltyNo": wb.get("lrNumber") or b.get("lrNumber") or b.get("id"),
            "goods": b.get("commodity") or b.get("goods") or "",
            "consignor": (b.get("pickup") or ""),
            "consignee": (b.get("drop") or ""),
            "acknowledged": bool(b.get("podPhotos") or b.get("deliveredAt")),
            "disputed": _status(b) == "disputed",
        })
    if status == "pending":
        rows = [r for r in rows if not r["acknowledged"] and not r["disputed"]]
    elif status == "disputed":
        rows = [r for r in rows if r["disputed"]]
    elif status == "acknowledged":
        rows = [r for r in rows if r["acknowledged"]]
    wide = rows
    return {
        "kpis": {
            "issued30d": sum(1 for r in wide if _in_last_days(r.get("createdAt"), 30)),
            "pendingAck": sum(1 for r in wide if not r["acknowledged"] and not r["disputed"]),
            "disputed": sum(1 for r in wide if r["disputed"]),
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
    }


@router.get("/booking-requests")
async def booking_requests(request: Request, status: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    rows, wide = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/transport/bookings", {"status": status}),
        _fetch_all_pages(client, headers, "/v1/admin/transport/bookings"),
    )
    if status:
        rows = [b for b in rows if status.lower() in str(b.get("status") or "").lower()]
    return {
        "kpis": {
            "pending": sum(1 for b in wide if _status(b) in ("requested", "pending")),
            "accepted": sum(1 for b in wide if _status(b) == "accepted"),
            "declined": sum(1 for b in wide if _status(b) in ("rejected", "declined")),
            "expired": sum(1 for b in wide if _status(b) == "expired"),
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
    }


@router.get("/load-board")
async def load_board(request: Request, status: str = "", goods: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    rows, wide = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/transport/load-board", {"status": status}),
        _fetch_all_pages(client, headers, "/v1/admin/transport/load-board"),
    )
    if status:
        rows = [r for r in rows if status.lower() in str(r.get("status") or "").lower()]
    if goods:
        rows = [r for r in rows if goods.lower() in str(r.get("goods") or "").lower()]
    matched = [r for r in wide if _status(r) in ("matched", "assigned")]
    return {
        "kpis": {
            "posted": len(wide),
            "matched": len(matched),
            "fulfilled": sum(1 for r in wide if _status(r) in {"fulfilled"} | _DONE),
            "avgMatchTime": None,  # upstream does not record match timestamps
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
        "goodsOptions": _options(wide, "goods"),
    }


@router.get("/live-trips")
async def live_trips(request: Request, liveOnly: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    bookings = await _fetch_all_pages(client, headers, "/v1/admin/transport/bookings")
    rows = []
    for b in bookings:
        waypoints = b.get("waypointsLog") or []
        progress = min(100, len([w for w in waypoints if w.get("waypoint") in _LIVE | _DONE]) * 25)
        rows.append({**b, "progressPct": b.get("progressPct") or progress, "eta": b.get("eta") or b.get("expectedDelivery", "")})
    if liveOnly in ("true", "1"):
        rows = [r for r in rows if _status(r) in _LIVE]
    today = _today()
    done_today = [r for r in bookings if _status(r) in _DONE and str(r.get("updatedAt") or r.get("createdAt", "")).startswith(today)]
    durations = []
    for b in bookings:
        started, done = _parse_dt(b.get("startedAt")), _parse_dt(b.get("deliveredAt"))
        if started and done:
            durations.append((done - started).total_seconds() / 3600)
    return {
        "kpis": {
            "liveNow": sum(1 for r in rows if _status(r) in _LIVE),
            "delayed": sum(1 for b in bookings if b.get("delayed")),
            "completedToday": len(done_today),
            "avgTripHours": round(sum(durations) / len(durations), 1) if durations else None,
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
    }


@router.get("/connections")
async def connections(request: Request, persona: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    rows, wide = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/vyapari/connections", {"persona": persona or "transporter"}),
        _fetch_all_pages(client, headers, "/v1/admin/vyapari/connections"),
    )
    if persona:
        rows = [r for r in rows if persona.lower() in str(r.get("targetPersona") or "").lower()]
    by_persona: dict[str, int] = {}
    for r in wide:
        key = str(r.get("targetPersona") or "—")
        by_persona[key] = by_persona.get(key, 0) + 1
    return {
        "kpis": {
            "total": len(wide),
            "new30d": sum(1 for r in wide if _in_last_days(r.get("connectedAt"), 30)),
            "byPersona": by_persona,
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
    }


@router.get("/trip-pnl")
async def trip_pnl(request: Request, sign: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    rows, wide = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/transport/trip-pnl"),
        _fetch_all_pages(client, headers, "/v1/admin/transport/trip-pnl"),
    )
    if sign == "profit":
        rows = [r for r in rows if (r.get("profitRupees") or 0) > 0]
    elif sign == "loss":
        rows = [r for r in rows if (r.get("profitRupees") or 0) < 0]
    with_pnl = [r for r in wide if _in_last_days(r.get("createdAt"), 30)]
    profitable = [r for r in with_pnl if (r.get("profitRupees") or 0) > 0]
    return {
        "kpis": {
            "trips30d": len(with_pnl),
            "profitablePct": round(len(profitable) / len(with_pnl) * 100) if with_pnl else 0,
            "totalFreight": round(sum(float(r.get("fare") or 0) for r in with_pnl), 0),
            "totalExpense": round(sum(float(r.get("expenseTotalRupees") or 0) for r in with_pnl), 0),
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
    }


def _owner_user(row: dict, id_key: str, name_key: str, phone_key: str) -> dict:
    return {
        "id": str(row.get(id_key) or ""),
        "name": str(row.get(name_key) or ""),
        "phone": str(row.get(phone_key) or ""),
        "persona": "transporter",
    }


def _permit_label(row: dict) -> str:
    ptype = str(row.get("permitType") or "").strip()
    expiry = _fmt_date_short(row.get("permitExpiry"))
    if ptype and expiry:
        return f"{ptype} · exp {expiry}"
    return ptype or (f"Exp {expiry}" if expiry else "")


def _pricing_label(row: dict) -> str:
    base = row.get("baseFare")
    per_km = row.get("perKmRate")
    parts = []
    if isinstance(base, (int, float)) and base > 0:
        parts.append(f"₹{base:g} base")
    if isinstance(per_km, (int, float)) and per_km > 0:
        parts.append(f"₹{per_km:g}/km")
    return " + ".join(parts)


def _fmt_date_short(value) -> str:
    dt = _parse_dt(value)
    return dt.strftime("%d/%m/%Y") if dt else ""


@router.get("/vehicles-drivers")
async def vehicles_drivers(
    request: Request,
    status: str = "",
    vehicleType: str = "",
    availability: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    wide_v, wide_d, vehicles_raw = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/transport/vehicles"),
        _fetch_all_pages(client, headers, "/v1/admin/transport/drivers"),
        _fetch_all_pages(client, headers, "/v1/admin/transport/vehicles", {"status": status}),
    )

    def _enrich_vehicle(v: dict) -> dict:
        return {
            **v,
            "vehicleNo": v.get("vehicleNo") or v.get("registrationNo") or "",
            "type": v.get("type") or v.get("vehicleType") or "",
            "permitLabel": _permit_label(v),
            "pricingLabel": _pricing_label(v),
            "docStatus": v.get("docStatus") or "pending",
            "_user": _owner_user(v, "ownerId", "ownerName", "ownerPhone"),
        }

    def _enrich_driver(d: dict) -> dict:
        vehicles_list = d.get("assignedVehicles") or []
        return {
            **d,
            "licenceNo": d.get("licenceNo") or "",
            "assignedVehiclesLabel": ", ".join(
                f"{v.get('registrationNo')}" + (f" ({v.get('vehicleType')})" if v.get("vehicleType") else "")
                for v in vehicles_list if isinstance(v, dict)
            ),
            "source": d.get("source") or "team",
            "_user": _owner_user(d, "fleetOwnerId", "transporterName", "transporterPhone"),
        }

    all_vehicles = [_enrich_vehicle(v) for v in wide_v]
    all_drivers = [_enrich_driver(d) for d in wide_d]
    vehicles = [_enrich_vehicle(v) for v in vehicles_raw]
    drivers = list(all_drivers)
    if status:
        vehicles = [v for v in vehicles if status.lower() in str(v.get("docStatus") or "").lower()]

    if vehicleType:
        needle = vehicleType.lower()
        vehicles = [v for v in vehicles if needle in str(v.get("type") or "").lower()]
    if availability == "available":
        vehicles = [v for v in vehicles if v.get("availableNow") is True]
    elif availability == "unavailable":
        vehicles = [v for v in vehicles if not v.get("availableNow")]
    elif availability == "suspended":
        vehicles = [v for v in vehicles if str(v.get("docStatus") or "").lower() == "suspended" or v.get("active") is False]
        drivers = [d for d in drivers if str(d.get("status") or "").lower() in ("suspended", "inactive") or d.get("active") is False]

    type_counts: dict[str, int] = {}
    for v in all_vehicles:
        t = str(v.get("type") or "").strip()
        if t:
            type_counts[t] = type_counts.get(t, 0) + 1

    verified = sum(
        1 for v in all_vehicles
        if v.get("docStatus") == "verified" and (v.get("assignedDriverName") or v.get("driverPhone"))
    )
    return {
        "kpis": {
            "vehicles": len(all_vehicles),
            "drivers": len(all_drivers),
            "verifiedPairs": verified,
            "pendingApproval": sum(1 for v in all_vehicles if v.get("docStatus") not in ("verified", "suspended", "rejected")),
        },
        "rows": vehicles,
        "total": len(vehicles),
        "page": 1,
        "pageSize": len(vehicles) or 1,
        "vehicleTypeOptions": [{"value": k, "label": f"{k} ({v})"} for k, v in sorted(type_counts.items())],
        "tabsData": {
            "vehicles": {"rows": vehicles, "total": len(vehicles)},
            "drivers": {"rows": drivers, "total": len(drivers)},
        },
    }
