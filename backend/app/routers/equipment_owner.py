"""Module 04.03 — Equipment Owner persona: overview + 4 doc-defined feature views.

Rows come from the upstream admin surface (/v1/admin/equipment*). KPIs are
computed from live rows per doc/04-personas/04-03-equipment-owner.md.
Mutations go through the audited operations engine (`ops/*` registry keys);
the upstream enforces X-Audit-Reason + writes its own audit rows.
"""

from datetime import datetime, timedelta, timezone
import asyncio

from fastapi import APIRouter, HTTPException, Query, Request

from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api/personas/equipment-owner", tags=["equipment-owner"])

OWNER_PROFILES = {"equipmentowner", "equipment_owner", "equipment"}
_ACCEPTED = {"accepted", "inprogress", "in_progress", "workstarted", "work_started"}
_COMPLETED = {"completed", "done", "workcompleted", "work_completed"}
_DECLINED = {"rejected", "declined", "cancelled", "expired"}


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

    pageSize stays at 100 — the upstream equipment endpoints validate le=100
    and reject anything larger with a 422."""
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


def _money(row: dict) -> float:
    for key in ("rentRupees", "totalRent", "amountRupees", "rent", "totalAmount"):
        value = row.get(key)
        if isinstance(value, (int, float)):
            return float(value)
    return 0.0


def _progress(row: dict) -> int:
    value = row.get("progressPct") or row.get("progress")
    if isinstance(value, (int, float)):
        return int(value)
    status = str(row.get("status", "")).lower()
    if status in _COMPLETED:
        return 100
    if status in ("workstarted", "work_started", "inprogress", "in_progress"):
        return 50
    if status in _ACCEPTED:
        return 25
    return 0


async def _enrich_users(client, headers, rows: list[dict], id_keys=("userId", "ownerId")) -> None:
    """Attach user names/phones for the first id-key present on each row."""
    ids = {str(r[k]) for r in rows for k in id_keys if r.get(k)}
    semaphore = asyncio.Semaphore(10)

    async def _brief(uid: str):
        async with semaphore:
            try:
                payload = await _get(client, headers, f"/v1/admin/users/{uid}/summary")
            except HTTPException:
                return uid, None
        user = payload.get("data") or payload
        if isinstance(user, dict):
            return uid, {"name": user.get("full_name") or user.get("name") or "", "phone": user.get("phone") or ""}
        return uid, None

    briefs = dict(pair for pair in await asyncio.gather(*(_brief(uid) for uid in ids)) if pair[1])
    for r in rows:
        for k in id_keys:
            uid = str(r.get(k) or "")
            if uid and uid in briefs:
                r.setdefault("_user", briefs[uid])
                break


def _bookings_only(rows: list[dict]) -> list[dict]:
    return [r for r in rows if r.get("entryType", "booking") == "booking"]


@router.get("/overview")
async def overview(request: Request):
    client = get_http(request)
    headers = pass_through_headers(request)

    users_payload = await _get(client, headers, "/v1/admin/users", page=1, pageSize=100)
    users = _rows(users_payload)
    owners = [u for u in users if str(u.get("primaryProfile") or u.get("activeProfile") or "").lower() in OWNER_PROFILES]

    equipment = _rows(await _get(client, headers, "/v1/admin/equipment", page=1, pageSize=100))
    bookings = _bookings_only(_rows(await _get(client, headers, "/v1/admin/equipment/bookings", status="all", page=1, pageSize=100)))
    bookings_30d = [b for b in bookings if _in_last_days(b.get("createdAt"), 30)]

    booked_today = {b.get("equipmentId") for b in bookings if b.get("date") == _today() and str(b.get("status", "")).lower() in _ACCEPTED}
    utilized = {b.get("equipmentId") for b in bookings_30d if str(b.get("status", "")).lower() in _ACCEPTED | _COMPLETED}
    utilization = round(len(utilized) / len(equipment) * 100) if equipment else 0

    return {
        "kpis": {
            "totalOwners": len(owners),
            "equipmentListed": len(equipment),
            "bookings30d": len(bookings_30d),
            "bookingValue30d": round(sum(_money(b) for b in bookings_30d), 2),
            "utilizationPct": utilization,
            "unitsBookedToday": len(booked_today),
            "pendingRequests": sum(1 for b in bookings if str(b.get("status", "")).lower() == "pending"),
        },
        "recentBookings": bookings[:5],
        "recentEquipment": equipment[:5],
    }


@router.get("/booking-requests")
async def booking_requests(
    request: Request,
    status: str = "",
    equipment: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    rows, wide = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/equipment/bookings", {"status": status or "all"}),
        _fetch_all_pages(client, headers, "/v1/admin/equipment/bookings", {"status": "all"}),
    )
    rows = _bookings_only(rows)
    wide = _bookings_only(wide)
    if status:
        rows = [r for r in rows if status.lower() in str(r.get("status", "")).lower()]
    if equipment:
        rows = [r for r in rows if equipment.lower() in str(r.get("equipmentName", "")).lower()]
    await _enrich_users(client, headers, rows, ("userId",))
    return {
        "kpis": {
            "pending": sum(1 for b in wide if str(b.get("status", "")).lower() == "pending"),
            "accepted": sum(1 for b in wide if str(b.get("status", "")).lower() in _ACCEPTED),
            "declined": sum(1 for b in wide if str(b.get("status", "")).lower() in _DECLINED),
            "expired": sum(1 for b in wide if str(b.get("status", "")).lower() == "expired"),
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
        "equipmentOptions": _options(wide, "equipmentName"),
    }


@router.get("/schedule")
async def schedule(request: Request, type: str = ""):
    """Per-unit schedule board: current booking, next booking, utilization bar.

    Utilization = distinct booked days (accepted/completed) in the last 30 days
    ÷ 30, capped at 100% — the bookings carry date-level slots upstream.
    """
    client = get_http(request)
    headers = pass_through_headers(request)
    equipment, bookings = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/equipment"),
        _fetch_all_pages(client, headers, "/v1/admin/equipment/bookings", {"status": "all"}),
    )
    bookings = _bookings_only(bookings)
    if type:
        equipment = [eq for eq in equipment if type.lower() in str(eq.get("type", "")).lower()]
    today = _today()

    by_equipment: dict[str, list[dict]] = {}
    for b in bookings:
        by_equipment.setdefault(str(b.get("equipmentId") or ""), []).append(b)

    rows = []
    for eq in equipment:
        eq_id = str(eq.get("id") or "")
        eq_bookings = sorted(by_equipment.get(eq_id, []), key=lambda b: str(b.get("date") or ""))
        active = [b for b in eq_bookings if str(b.get("status", "")).lower() in _ACCEPTED]
        current = next((b for b in active if b.get("date") == today), None)
        upcoming = next((b for b in active if str(b.get("date") or "") > today), None)
        recent = [b for b in eq_bookings if str(b.get("date") or "") >= (_now() - timedelta(days=30)).date().isoformat()
                  and str(b.get("status", "")).lower() in _ACCEPTED | _COMPLETED]
        utilization = min(100, round(len({b.get("date") for b in recent}) / 30 * 100))
        rows.append({
            **eq,
            "currentBooking": current,
            "nextBooking": upcoming,
            "bookings30d": len(recent),
            "utilizationPct": utilization,
        })

    idle = sum(1 for r in rows if r["bookings30d"] == 0)
    booked_today = sum(1 for r in rows if r["currentBooking"] is not None)
    return {
        "kpis": {
            "unitsBookedToday": booked_today,
            "utilizationPct": round(sum(r["utilizationPct"] for r in rows) / len(rows)) if rows else 0,
            "idleUnits": idle,
            "upcomingReturns": sum(1 for r in rows if r["nextBooking"] is not None),
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 50,
        "typeOptions": _options(equipment, "type"),
    }


@router.get("/equipment")
async def equipment_view(
    request: Request,
    status: str = "",
    type: str = "",
    location: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    all_rows = await _fetch_all_pages(client, headers, "/v1/admin/equipment")
    await _enrich_users(client, headers, all_rows, ("ownerId",))
    rows = all_rows
    if status:
        rows = [r for r in rows if status in str(r.get("docStatus", "")).lower()]
    if type:
        rows = [r for r in rows if type.lower() in str(r.get("type", "")).lower()]
    if location:
        rows = [r for r in rows if location.lower() in str(r.get("location", "")).lower()]
    return {
        "kpis": {
            "listed": len(all_rows),
            "live": sum(1 for r in all_rows if r.get("docStatus") == "verified" and r.get("active", True)),
            "pendingApproval": sum(1 for r in all_rows if r.get("docStatus") not in ("verified", "suspended", "rejected")),
            "suspended": sum(1 for r in all_rows if r.get("docStatus") in ("suspended", "rejected")),
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
        "typeOptions": _options(all_rows, "type"),
        "locationOptions": _options(all_rows, "location"),
    }


@router.get("/progress")
async def progress(request: Request, status: str = "", equipment: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    bookings, wide = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/equipment/bookings", {"status": status or "all"}),
        _fetch_all_pages(client, headers, "/v1/admin/equipment/bookings", {"status": "all"}),
    )
    bookings = _bookings_only(bookings)
    wide = _bookings_only(wide)
    if status:
        bookings = [b for b in bookings if status.lower() in str(b.get("status", "")).lower()]
    if equipment:
        bookings = [b for b in bookings if equipment.lower() in str(b.get("equipmentName", "")).lower()]
    await _enrich_users(client, headers, bookings, ("userId",))
    rows = [{**b, "progressPct": _progress(b)} for b in bookings]

    in_progress = [b for b in wide if str(b.get("status", "")).lower() in _ACCEPTED and str(b.get("date") or "") < _today()]
    completed_30d = [b for b in wide if str(b.get("status", "")).lower() in _COMPLETED and _in_last_days(b.get("updatedAt") or b.get("date"), 30)]
    durations = []
    for b in completed_30d:
        started, done = _parse_dt(b.get("startedAt")), _parse_dt(b.get("completedAt") or b.get("updatedAt"))
        if started and done:
            durations.append((done - started).total_seconds() / 3600)
    avg_hours = round(sum(durations) / len(durations), 1) if durations else None

    return {
        "kpis": {
            "inProgress": len(in_progress),
            "delayed": sum(1 for b in wide if str(b.get("status", "")).lower() == "delayed"),
            "completed30d": len(completed_30d),
            "avgCompletionHours": avg_hours,
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
        "equipmentOptions": _options(wide, "equipmentName"),
    }
