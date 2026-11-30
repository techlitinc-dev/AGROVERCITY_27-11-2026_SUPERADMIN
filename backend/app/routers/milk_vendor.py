"""Module 04.07 — Milk Vendor (Doodhwala) persona: overview + 8 doc-defined views.

Billing-centric read surfaces over the new /v1/admin/milk-vendor/* endpoints
plus audited corrections (cancel/void/correct) via the operations engine.
KPIs per doc/04-personas/04-07-milk-vendor.md.
"""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Query, Request

from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api/personas/milk-vendor", tags=["milk-vendor"])

VENDOR_PROFILES = {"milkvendor", "milk_vendor", "doodhwala", "dairymanager", "dairy_manager"}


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


def _this_month():
    return _now().strftime("%Y-%m")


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


def _litres(row: dict) -> float:
    ml = row.get("quantityMilliLitres") or row.get("quantityLitres") or 0
    try:
        ml = float(ml)
    except (TypeError, ValueError):
        return 0.0
    return ml / 1000 if row.get("quantityMilliLitres") else ml


@router.get("/overview")
async def overview(request: Request):
    client = get_http(request)
    headers = pass_through_headers(request)

    users_payload = await _get(client, headers, "/v1/admin/users", page=1, pageSize=100)
    users = _rows(users_payload)
    vendors = [u for u in users if str(u.get("primaryProfile") or u.get("activeProfile") or "").lower() in VENDOR_PROFILES]

    clients = _rows(await _get(client, headers, "/v1/admin/milk-vendor/clients", page=1, pageSize=100))
    deliveries = _rows(await _get(client, headers, "/v1/admin/milk-vendor/deliveries", page=1, pageSize=100))
    bills = _rows(await _get(client, headers, "/v1/admin/milk-vendor/bills", page=1, pageSize=100))

    today = _today()
    today_deliveries = [d for d in deliveries if str(d.get("deliveryDate", "")) == today and str(d.get("status", "")).lower() != "skipped"]
    month_bills = [b for b in bills if str(b.get("createdAt", "")).startswith(_this_month())]
    paid = [b for b in month_bills if str(b.get("status", "")).lower() in ("paid", "settled")]

    def _gross(b: dict) -> float:
        return float(b.get("grossTotalPaisa") or 0) / 100

    return {
        "kpis": {
            "totalVendors": len(vendors),
            "activeClients": sum(1 for c in clients if str(c.get("status", "")).lower() == "active"),
            "dailyVolumeToday": round(sum(_litres(d) for d in today_deliveries), 1),
            "monthlyBilling": round(sum(_gross(b) for b in month_bills), 0),
            "collectionRate": round(len(paid) / len(month_bills) * 100) if month_bills else 0,
            "activeRoutes": len({str(d.get("vendorId")) for d in today_deliveries}),
        },
        "recentBills": bills[:5],
        "recentClients": clients[:5],
    }


@router.get("/bills-payments")
async def bills_payments(request: Request, status: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/milk-vendor/bills", status=status, page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/milk-vendor/bills", page=1, pageSize=100))
    month = [b for b in wide if str(b.get("createdAt", "")).startswith(_this_month())]
    paid = [b for b in month if str(b.get("status", "")).lower() in ("paid", "settled")]

    def _gross(b: dict) -> float:
        return float(b.get("grossTotalPaisa") or 0) / 100
    collected = sum(_gross(b) for b in paid)
    total = sum(_gross(b) for b in month)

    return {
        "kpis": {
            "issuedMonth": len(month),
            "paid": len(paid),
            "overdue": sum(1 for b in month if str(b.get("status", "")).lower() in ("shared", "sent") and float(b.get("balancePaisa") or 0) > 0),
            "collectionPct": round(collected / total * 100) if total else 0,
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/clients")
async def clients(request: Request, status: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/milk-vendor/clients", status=status, page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/milk-vendor/clients", page=1, pageSize=100))
    return {
        "kpis": {
            "total": len(wide),
            "active": sum(1 for c in wide if str(c.get("status", "")).lower() == "active"),
            "paused": sum(1 for c in wide if str(c.get("status", "")).lower() == "paused"),
            "new30d": sum(1 for c in wide if _in_last_days(c.get("createdAt"), 30)),
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/customer-passbook")
async def customer_passbook(request: Request, page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/milk-vendor/payments", page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/milk-vendor/payments", page=1, pageSize=100))
    advances = [p for p in wide if str(p.get("type", "")).lower() in ("advance", "advancepayment") or p.get("isAdvance")]
    active_clients = _rows(await _get(client, headers, "/v1/admin/milk-vendor/clients", status="active", page=1, pageSize=100))
    return {
        "kpis": {
            "entries30d": sum(1 for p in wide if _in_last_days(p.get("createdAt"), 30)),
            "advanceBalance": round(sum(float(p.get("amountPaisa") or 0) for p in advances) / 100, 0),
            "avgDailyEntries": round(len(wide) / 30, 1) if wide else 0,
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/delivery-analytics")
async def delivery_analytics(request: Request, page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/milk-vendor/deliveries", page=page, pageSize=min(pageSize, 100))
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/milk-vendor/deliveries", page=1, pageSize=100))
    today = _today()
    today_rows = [d for d in wide if str(d.get("deliveryDate", "")) == today]
    delivered = [d for d in today_rows if str(d.get("status", "")).lower() == "delivered"]
    return {
        "kpis": {
            "deliveriesToday": len(delivered),
            "onTimePct": round(len([d for d in delivered if not d.get("delayed")]) / len(delivered) * 100) if delivered else 0,
            "skipped": sum(1 for d in today_rows if str(d.get("status", "")).lower() == "skipped"),
            "avgRouteTime": None,  # upstream does not record per-route timings
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/milk-rates")
async def milk_rates(request: Request, page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/milk-vendor/rates", page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/milk-vendor/rates", page=1, pageSize=100))
    fats = [float(r.get("fatPercent") or 0) for r in wide if r.get("fatPercent")]
    snfs = [float(r.get("snfPercent") or 0) for r in wide if r.get("snfPercent")]
    return {
        "kpis": {
            "rateCards": len(wide),
            "avgFat": round(sum(fats) / len(fats), 1) if fats else None,
            "avgSnf": round(sum(snfs) / len(snfs), 1) if snfs else None,
            "changes30d": sum(1 for r in wide if _in_last_days(r.get("updatedAt") or r.get("effectiveFrom"), 30)),
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/monthly-billing")
async def monthly_billing(request: Request, page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/milk-vendor/bills", page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/milk-vendor/bills", page=1, pageSize=100))

    def _cycle(b: dict) -> str:
        return str(b.get("periodMonth") or str(b.get("createdAt", ""))[:7] or "—")

    cycles: dict[str, dict] = {}
    for b in wide:
        c = cycles.setdefault(_cycle(b), {"customers": 0, "gross": 0.0, "statuses": set()})
        c["customers"] += 1
        c["gross"] += float(b.get("grossTotalPaisa") or 0) / 100
        c["statuses"].add(str(b.get("status", "")).lower())

    statuses = [s for c in cycles.values() for s in c["statuses"]]
    return {
        "kpis": {
            "cyclesOpen": sum(1 for c in cycles.values() if "paid" not in c["statuses"] and "cancelled" not in c["statuses"]),
            "generated": len(wide),
            "settled": sum(1 for c in cycles.values() if "paid" in c["statuses"]),
            "disputed": sum(1 for s in statuses if "dispute" in s),
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/punch-sheet")
async def punch_sheet(request: Request, date: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/milk-vendor/deliveries", date=date, page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/milk-vendor/deliveries", page=1, pageSize=100))
    today = _today()
    today_rows = [d for d in wide if str(d.get("deliveryDate", "")) == today]
    punched = [d for d in today_rows if str(d.get("status", "")).lower() == "delivered"]
    return {
        "kpis": {
            "punchesToday": len(punched),
            "missed": sum(1 for d in today_rows if str(d.get("status", "")).lower() in ("skipped", "missed")),
            "avgQtyLitres": round(sum(_litres(d) for d in punched) / len(punched), 1) if punched else 0,
            "corrections": sum(1 for d in wide if d.get("corrections")),
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/todays-schedule")
async def todays_schedule(request: Request, page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    today = _today()
    payload = await _get(client, headers, "/v1/admin/milk-vendor/deliveries", date=today, page=page, pageSize=pageSize)
    rows = _rows(payload)
    done = [d for d in rows if str(d.get("status", "")).lower() == "delivered"]
    return {
        "kpis": {
            "routesToday": len({str(d.get("vendorId")) for d in rows}),
            "stopsDone": len(done),
            "stopsPending": len(rows) - len(done),
            "litresSoFar": round(sum(_litres(d) for d in done), 1),
            "delayed": sum(1 for d in done if d.get("delayed")),
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }
