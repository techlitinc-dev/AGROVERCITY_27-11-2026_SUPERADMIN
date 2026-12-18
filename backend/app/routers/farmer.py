"""Module 04.05 — Farmer persona: overview + 10 doc-defined feature views.

Most views proxy existing upstream admin surfaces (transport, lots, mandi,
equipment bookings, demands, follows, disease scans); AI Crop Plan and My Crops
use the new /v1/admin/crop-cycles endpoint. KPIs per doc
04-personas/04-05-farmer.md; mutations via the audited operations engine.
"""

import asyncio
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Query, Request

from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api/personas/farmer", tags=["farmer"])

FARMER_PROFILES = {"farmer"}
_ACCEPTED = {"accepted", "enroute", "in_transit", "intransit"}
_COMPLETED = {"delivered", "completed"}
_CANCELLED = {"cancelled", "rejected", "expired"}
_SOLD_LOT = {"sold", "completed", "closed"}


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


def _diag_text(row: dict) -> str:
    d = row.get("diagnosis")
    if isinstance(d, dict):
        return str(d.get("label") or d.get("disease") or d.get("issue") or "")
    return str(d or "")


async def _user_directory(client, headers) -> dict[str, dict]:
    users: list[dict] = []
    page = 1
    while page <= 20:
        payload = await _get(client, headers, "/v1/admin/users", page=page, pageSize=100)
        batch = _rows(payload)
        users.extend(batch)
        total = payload.get("total")
        if not batch or (isinstance(total, int) and len(users) >= total) or len(batch) < 100:
            break
        page += 1
    return {str(u["id"]): u for u in users if u.get("id")}


def _enrich_crops(rows: list[dict], users: dict[str, dict]) -> list[dict]:
    enriched = []
    for row in rows:
        uid = str(row.get("userId") or row.get("farmerId") or "")
        user = users.get(uid) or {}
        details = row.get("planDetails") if isinstance(row.get("planDetails"), dict) else {}
        area = row.get("areaAcres")
        if not isinstance(area, (int, float)) or area <= 0:
            for candidate in (details.get("areaAcres"), details.get("plotSizeAcres"), user.get("landAreaAcres")):
                if isinstance(candidate, (int, float)) and candidate > 0:
                    area = candidate
                    break
        stage = row.get("stage") or row.get("status")
        is_deleted = bool(
            row.get("isDeleted")
            or row.get("deletedAt")
            or str(row.get("status") or "").strip().lower() == "deleted"
        )
        enriched.append({
            **row,
            "areaAcres": area,
            "stage": stage,
            "status": "deleted" if is_deleted else (row.get("status") or stage or ""),
            "isDeleted": is_deleted,
            "deletedAt": row.get("deletedAt") or "",
            "deletedBy": row.get("deletedBy") or "",
            "deletedByRole": row.get("deletedByRole") or "",
            "deleteReason": row.get("deleteReason") or "",
            "source": "AI Plan" if row.get("fromPlanner") else "Manual",
            "farmerName": user.get("name") or "",
            "farmerPhone": user.get("phone") or "",
            "_user": {
                "id": uid,
                "name": user.get("name") or "",
                "phone": user.get("phone") or "",
                "persona": user.get("primaryProfile") or user.get("activeProfile") or "farmer",
            },
        })
    return enriched


def _plan_step_count(row: dict) -> int | None:
    plan = row.get("planDetails")
    if not isinstance(plan, dict):
        return None
    steps = plan.get("steps") if isinstance(plan.get("steps"), list) else plan.get("tasks")
    return len(steps) if isinstance(steps, list) else None


@router.get("/overview")
async def overview(request: Request):
    client = get_http(request)
    headers = pass_through_headers(request)

    users_payload = await _get(client, headers, "/v1/admin/users", page=1, pageSize=100)
    users = _rows(users_payload)
    farmers = [u for u in users if str(u.get("primaryProfile") or u.get("activeProfile") or "").lower() in FARMER_PROFILES]
    verified = sum(1 for u in farmers if str(u.get("kycStatus", "")).lower() == "verified")

    crops = _rows(await _get(client, headers, "/v1/admin/crop-cycles", deleted="false", page=1, pageSize=100))
    lots = _rows(await _get(client, headers, "/v1/admin/lots", page=1, pageSize=100))
    trips = _rows(await _get(client, headers, "/v1/admin/transport/bookings", page=1, pageSize=100))

    return {
        "kpis": {
            "totalFarmers": len(farmers),
            "kycVerifiedPct": round(verified / len(farmers) * 100) if farmers else 0,
            "activeThisWeek": sum(1 for u in farmers if _in_last_days(u.get("updatedAt") or u.get("lastLoginAt") or u.get("createdAt"), 7)),
            "cropsRegistered": len(crops),
            "produceListed30d": sum(1 for r in lots if _in_last_days(r.get("createdAt") or r.get("listedAt"), 30)),
            "vehicleBookings30d": sum(1 for r in trips if _in_last_days(r.get("createdAt"), 30)),
        },
        "recentLots": lots[:5],
        "recentTrips": trips[:5],
    }


@router.get("/ai-crop-plan")
async def ai_crop_plan(request: Request, crop: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload, users = await asyncio.gather(
        _get(client, headers, "/v1/admin/crop-cycles", planner="true", deleted="false", crop=crop, page=page, pageSize=pageSize),
        _user_directory(client, headers),
    )
    rows = _enrich_crops(_rows(payload), users)
    wide = _enrich_crops(_rows(await _get(client, headers, "/v1/admin/crop-cycles", planner="true", deleted="false", page=1, pageSize=100)), users)
    crop_counts: dict[str, int] = {}
    step_counts = []
    for r in wide:
        key = str(r.get("crop") or "—")
        crop_counts[key] = crop_counts.get(key, 0) + 1
        n = _plan_step_count(r)
        if n is not None:
            step_counts.append(n)
    top = max(crop_counts, key=crop_counts.get) if crop_counts else None
    return {
        "kpis": {
            "plans30d": sum(1 for r in wide if _in_last_days(r.get("createdAt"), 30)),
            "uniqueFarmers": len({str(r.get("userId")) for r in wide if r.get("userId")}),
            "topCrop": top,
            "avgSteps": round(sum(step_counts) / len(step_counts), 1) if step_counts else None,
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/ai-doctor")
async def ai_doctor(request: Request, page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/advisory/scans", page=page, pageSize=min(pageSize, 100))
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/advisory/scans", page=1, pageSize=100))
    issue_counts: dict[str, int] = {}
    for r in wide:
        issue = _diag_text(r) or "—"
        issue_counts[issue] = issue_counts.get(issue, 0) + 1
    top_issue = max(issue_counts, key=issue_counts.get) if issue_counts else None
    photo_based = sum(1 for r in wide if r.get("photoUrl"))
    escalated = sum(1 for r in wide if str(r.get("status", "")).lower() == "escalated")
    return {
        "kpis": {
            "consultations30d": sum(1 for r in wide if _in_last_days(r.get("createdAt"), 30)),
            "topIssue": top_issue,
            "photoBasedPct": round(photo_based / len(wide) * 100) if wide else 0,
            "escalationRate": round(escalated / len(wide) * 100) if wide else 0,
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
        "metrics": payload.get("metrics") or {},
    }


@router.get("/book-vehicle")
async def book_vehicle(request: Request, status: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/transport/bookings", status=status or None, page=page, pageSize=min(pageSize, 100))
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/transport/bookings", page=1, pageSize=100))
    return {
        "kpis": {
            "bookings30d": sum(1 for r in wide if _in_last_days(r.get("createdAt"), 30)),
            "pending": sum(1 for r in wide if str(r.get("status", "")).lower() in ("requested", "pending")),
            "completed": sum(1 for r in wide if str(r.get("status", "")).lower() in _COMPLETED),
            "cancelled": sum(1 for r in wide if str(r.get("status", "")).lower() in _CANCELLED),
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
    wide = _rows(await _get(client, headers, "/v1/admin/mandi/rates", page=1, pageSize=100))
    crops = {str(r.get("crop")) for r in wide if r.get("crop")}
    mandis = {str(r.get("mandi")) for r in wide if r.get("mandi")}
    updates_7d = [r for r in wide if _in_last_days(r.get("updatedAt") or r.get("date"), 7)]
    by_crop: dict[str, list[dict]] = {}
    for r in wide:
        by_crop.setdefault(str(r.get("crop") or "—"), []).append(r)
    mover, mover_pct = None, 0.0
    for c, rs in by_crop.items():
        priced = sorted((r for r in rs if isinstance(r.get("modalPrice"), (int, float))), key=lambda r: str(r.get("date") or r.get("updatedAt") or ""))
        if len(priced) >= 2 and priced[0]["modalPrice"]:
            pct = (priced[-1]["modalPrice"] - priced[0]["modalPrice"]) / priced[0]["modalPrice"] * 100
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
    payload = await _get(client, headers, "/v1/admin/vyapari/connections", persona=persona or "farmer", page=page, pageSize=min(pageSize, 100))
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


@router.get("/crops")
async def crops(request: Request, crop: str = "", stage: str = "", source: str = "", status: str = "", page: int = 1, pageSize: int = 50):
    """All farmer crop cycles — manual + AI plans, including soft-deleted rows
    (status=active|deleted filters them; KPIs always count active crops only)."""
    client = get_http(request)
    headers = pass_through_headers(request)
    payload, users = await asyncio.gather(
        _get(client, headers, "/v1/admin/crop-cycles", crop=crop, page=page, pageSize=pageSize),
        _user_directory(client, headers),
    )
    rows = _enrich_crops(_rows(payload), users)
    wide = _enrich_crops(_rows(await _get(client, headers, "/v1/admin/crop-cycles", page=1, pageSize=100)), users)
    if stage:
        rows = [r for r in rows if stage.lower() in str(r.get("stage") or "").lower()]
        wide = [r for r in wide if stage.lower() in str(r.get("stage") or "").lower()]
    if source in ("planner", "manual"):
        want_planner = source == "planner"
        rows = [r for r in rows if bool(r.get("fromPlanner")) is want_planner]
        wide = [r for r in wide if bool(r.get("fromPlanner")) is want_planner]
    if status in ("active", "deleted"):
        want_deleted = status == "deleted"
        rows = [r for r in rows if bool(r.get("isDeleted")) is want_deleted]
    active_wide = [r for r in wide if not r.get("isDeleted")]
    growing = sum(1 for r in active_wide if str(r.get("stage") or r.get("status") or "").lower() == "growing")
    harvested = sum(1 for r in active_wide if str(r.get("stage") or r.get("status") or "").lower() in ("harvested", "completed"))
    return {
        "kpis": {
            "registered": len(active_wide),
            "hectares": round(sum(float(r.get("areaAcres") or 0) for r in active_wide) * 0.4047, 1),
            "growing": growing,
            "harvested": harvested,
        },
        "rows": rows,
        "total": len(rows) if (source or status or stage) else payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


def _lot_location(row: dict) -> str:
    parts: list[str] = []
    village = str(row.get("village") or "").strip()
    if village:
        parts.append(village)
    loc = row.get("location")
    if isinstance(loc, dict):
        candidates = (loc.get("village"), loc.get("district"), loc.get("state"))
    elif loc:
        candidates = (loc,)
    else:
        candidates = ()
    for val in candidates:
        text = str(val or "").strip()
        if text and text.lower() not in {p.lower() for p in parts}:
            parts.append(text)
    return ", ".join(parts)


def _enrich_lots(rows: list[dict], users: dict[str, dict]) -> list[dict]:
    enriched = []
    for row in rows:
        uid = str(row.get("farmerId") or row.get("userId") or row.get("sellerId") or "")
        user = users.get(uid) or {}
        qty = row.get("quantityQuintals")
        if qty is None:
            qty = row.get("quantityQuintal") if row.get("quantityQuintal") is not None else row.get("quantity")
        rate = row.get("expectedRate")
        if rate is None:
            rate = row.get("expectedPricePerQuintal")
        photos = row.get("photos")
        if not isinstance(photos, list):
            photos = [photos] if photos else []
        photos = [p for p in photos if p]
        enriched.append({
            **row,
            "quantityQuintals": qty,
            "expectedRate": rate,
            "variety": row.get("variety") or "",
            "grade": row.get("grade") or "",
            "harvestDate": row.get("harvestDate") or "",
            "locationLabel": _lot_location(row),
            "photos": photos,
            "photoCount": len(photos),
            "status": str(row.get("status") or "open"),
            "farmerName": user.get("name") or "",
            "farmerPhone": user.get("phone") or "",
            "_user": {
                "id": uid,
                "name": user.get("name") or "",
                "phone": user.get("phone") or "",
                "persona": user.get("primaryProfile") or user.get("activeProfile") or "farmer",
            },
        })
    return enriched


@router.get("/produce")
async def produce(request: Request, status: str = "", crop: str = "", grade: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload, users = await asyncio.gather(
        _get(client, headers, "/v1/admin/lots", status=status, page=page, pageSize=min(pageSize, 100)),
        _user_directory(client, headers),
    )
    rows = _enrich_lots(_rows(payload), users)
    wide = _enrich_lots(_rows(await _get(client, headers, "/v1/admin/lots", page=1, pageSize=100)), users)
    if crop:
        rows = [r for r in rows if crop.lower() in str(r.get("crop") or "").lower()]
    if grade:
        rows = [r for r in rows if str(r.get("grade") or "").lower() == grade.lower()]
    sold_30d = [r for r in wide if str(r.get("status", "")).lower() in _SOLD_LOT and _in_last_days(r.get("updatedAt") or r.get("createdAt"), 30)]
    crop_counts: dict[str, int] = {}
    grade_counts: dict[str, int] = {}
    for r in wide:
        name = str(r.get("crop") or "").strip()
        if name:
            crop_counts[name] = crop_counts.get(name, 0) + 1
        g = str(r.get("grade") or "").strip()
        if g:
            grade_counts[g] = grade_counts.get(g, 0) + 1
    return {
        "kpis": {
            "listings30d": sum(1 for r in wide if _in_last_days(r.get("createdAt") or r.get("listedAt"), 30)),
            "live": sum(1 for r in wide if str(r.get("status", "")).lower() == "open"),
            "sold": sum(1 for r in wide if str(r.get("status", "")).lower() in _SOLD_LOT),
            "qtySold30d": round(sum(float(r.get("quantityQuintals") or 0) for r in sold_30d), 1),
        },
        "rows": rows,
        "total": len(rows) if (crop or grade) else payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
        "cropOptions": [{"value": k, "label": f"{k} ({v})"} for k, v in sorted(crop_counts.items())],
        "gradeOptions": [{"value": k, "label": f"Grade {k} ({v})"} for k, v in sorted(grade_counts.items())],
    }


@router.get("/rent-land")
async def rent_land(request: Request, status: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    # Enquiries (lease requests) are the farmer-side lens of the land flow.
    payload = await _get(client, headers, "/v1/admin/land/lease-requests", status=status, page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/land/lease-requests", page=1, pageSize=100))
    leases = _rows(await _get(client, headers, "/v1/admin/land/leases", page=1, pageSize=100))
    active = sum(1 for r in leases if str(r.get("status", "")).lower() in ("active", "signed", "ongoing"))
    rents = [float(r.get("rentRupees") or r.get("rentPerYear") or 0) for r in leases if r.get("rentRupees") or r.get("rentPerYear")]
    return {
        "kpis": {
            "enquiries30d": sum(1 for r in wide if _in_last_days(r.get("createdAt"), 30)),
            "leasesSigned": len(leases),
            "activeLeases": active,
            "avgRent": round(sum(rents) / len(rents)) if rents else None,
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


def _fmt_day(value) -> str:
    dt = _parse_dt(str(value or "")[:10])
    return dt.strftime("%d/%m/%Y") if dt else ""


def _period_label(start, end) -> str:
    a = _fmt_day(start)
    b = _fmt_day(end)
    if a and b and a != b:
        return f"{a} – {b}"
    return a or b or "—"


def _enrich_machinery_demands(rows: list[dict], users: dict[str, dict]) -> list[dict]:
    enriched = []
    for row in rows:
        uid = str(row.get("userId") or "")
        user = users.get(uid) or {}
        quotes = [q for q in (row.get("quotes") or []) if isinstance(q, dict)]
        rates = [float(q["rateRupees"]) for q in quotes if isinstance(q.get("rateRupees"), (int, float))]
        enriched.append({
            **row,
            "machineType": row.get("machineType") or "",
            "period": _period_label(row.get("dateFrom"), row.get("dateTo")),
            "village": row.get("village") or "",
            "acres": row.get("acres") or 0,
            "budgetPerHourRupees": row.get("budgetPerHourRupees"),
            "quoteCount": len(quotes),
            "lowestQuoteRupees": min(rates) if rates else None,
            "quotes": quotes,
            "notes": row.get("notes") or "",
            "status": str(row.get("status") or "open"),
            "_user": {
                "id": uid,
                "name": user.get("name") or row.get("userName") or "",
                "phone": user.get("phone") or "",
                "persona": user.get("primaryProfile") or user.get("activeProfile") or "farmer",
            },
        })
    return enriched


def _enrich_machinery_bookings(rows: list[dict], users: dict[str, dict]) -> list[dict]:
    enriched = []
    for row in rows:
        uid = str(row.get("userId") or row.get("farmerId") or "")
        user = users.get(uid) or {}
        period = _period_label(row.get("date") or row.get("dateFrom"), row.get("dateTo") or row.get("date"))
        slot = str(row.get("slotName") or "").strip()
        enriched.append({
            **row,
            "equipmentName": row.get("equipmentName") or row.get("machineType") or "",
            "period": f"{period} · {slot}" if slot else period,
            "rentRupees": row.get("rentRupees") if row.get("rentRupees") is not None else row.get("totalRent"),
            "status": str(row.get("status") or "pending"),
            "_user": {
                "id": uid,
                "name": user.get("name") or row.get("farmerName") or "",
                "phone": user.get("phone") or "",
                "persona": user.get("primaryProfile") or user.get("activeProfile") or "farmer",
            },
        })
    return enriched


@router.get("/rent-machinery")
async def rent_machinery(request: Request, status: str = "", machineType: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    demands_payload, bookings_payload, users = await asyncio.gather(
        _get(client, headers, "/v1/admin/equipment/demand-posts", page=1, pageSize=100),
        _get(client, headers, "/v1/admin/equipment/bookings", status="all", page=1, pageSize=100),
        _user_directory(client, headers),
    )
    all_demands = _enrich_machinery_demands(_rows(demands_payload), users)
    all_bookings = _enrich_machinery_bookings(
        [r for r in _rows(bookings_payload) if r.get("entryType", "booking") == "booking"],
        users,
    )

    demands = all_demands
    bookings = all_bookings
    if status:
        demands = [r for r in demands if str(r.get("status") or "").lower() == status.lower()]
        bookings = [r for r in bookings if str(r.get("status") or "").lower() == status.lower()]
    if machineType:
        needle = machineType.lower()
        demands = [r for r in demands if needle in str(r.get("machineType") or "").lower()]
        bookings = [r for r in bookings if needle in f"{r.get('equipmentName') or ''} {r.get('equipmentType') or ''}".lower()]

    active = [r for r in all_bookings if str(r.get("status", "")).lower() in _ACCEPTED]
    completed_30d = [r for r in all_bookings if str(r.get("status", "")).lower() in _COMPLETED and _in_last_days(r.get("updatedAt") or r.get("createdAt"), 30)]
    machine_counts: dict[str, int] = {}
    for r in all_demands:
        name = str(r.get("machineType") or "").strip()
        if name:
            machine_counts[name] = machine_counts.get(name, 0) + 1
    for r in all_bookings:
        name = str(r.get("equipmentName") or "").strip()
        if name:
            machine_counts[name] = machine_counts.get(name, 0) + 1

    return {
        "kpis": {
            "requests30d": sum(1 for r in all_demands if _in_last_days(r.get("createdAt"), 30)),
            "openRequests": sum(1 for r in all_demands if str(r.get("status", "")).lower() == "open"),
            "activeRentals": len(active),
            "revenue30d": round(sum(float(r.get("rentRupees") or 0) for r in completed_30d), 2),
        },
        "rows": demands,
        "total": len(demands),
        "tabsData": {
            "demands": {"rows": demands, "total": len(demands)},
            "bookings": {"rows": bookings, "total": len(bookings)},
        },
        "machineTypeOptions": [{"value": k, "label": f"{k} ({v})"} for k, v in sorted(machine_counts.items())],
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/vyapari-requirements")
async def vyapari_requirements(request: Request, status: str = "", crop: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/vyapari/requirements", status=status, crop=crop, page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/vyapari/requirements", page=1, pageSize=100))
    responses = sum(int(r.get("responses") or 0) for r in wide)
    fulfilled = sum(1 for r in wide if str(r.get("status", "")).lower() in ("fulfilled", "closed", "matched"))
    responded = sum(1 for r in wide if int(r.get("responses") or 0) > 0)
    return {
        "kpis": {
            "visible": len(wide),
            "responses30d": responses,
            "matched": sum(1 for r in wide if str(r.get("status", "")).lower() == "matched"),
            "fulfilmentPct": round(fulfilled / len(wide) * 100) if wide else 0,
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }
