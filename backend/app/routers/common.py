"""Common features (Module 05) — cross-persona views.

05.01 Ads & Promotions: campaign status + performance across personas, with
audited pause/resume. 05.02 Agri Market: products & orders tabs with GMV
KPIs from the upstream analytics surface, with audited order force-cancel.
"""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Query, Request

from app import audit
from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api/common", tags=["common"])

# Upstream persona spellings -> superadmin persona keys (ads carry an
# advertiserPersona string; matching is alias-substring based).
PERSONA_ALIASES = {
    "agriMarketSeller": ("seller", "agrimarketseller", "agri_market_seller"),
    "agriVyapari": ("broker", "vyapari", "agrivyapari"),
    "equipmentOwner": ("equipment", "equipmentowner", "equipment_owner"),
    "farmLandlord": ("landlord", "farmlandlord", "farm_landlord"),
    "farmer": ("farmer",),
    "gurukulInstructor": ("instructor", "teacher", "gurukulinstructor"),
    "milkVendor": ("milk", "doodhwala", "dairy", "milkvendor"),
    "transporter": ("transporter", "transport", "driver"),
    "womenHub": ("women", "woman", "womenhub"),
}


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


async def _post(client, headers, path, json_body):
    resp = await client.request("POST", path, headers=headers, json=json_body)
    if resp.status_code in (401, 403):
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    payload = resp.json()
    if resp.status_code >= 400:
        if isinstance(payload, dict) and isinstance(payload.get("error"), dict):
            err = payload["error"]
            raise HTTPException(
                status_code=resp.status_code,
                detail={"code": err.get("code", "UPSTREAM_ERROR"), "message": err.get("message", "UPSTREAM_ERROR"),
                        "fieldErrors": err.get("fieldErrors", {})},
            )
        raise HTTPException(status_code=502, detail=f"upstream {path} returned {resp.status_code}")
    return payload


def _rows(payload) -> list[dict]:
    data = payload.get("data") or payload.get("items") or [] if isinstance(payload, dict) else []
    return [r for r in data if isinstance(r, dict)]


async def _fetch_all_pages(client, headers, path: str, params: dict | None = None, max_pages: int = 20) -> list[dict]:
    """Page through every upstream result so search/filters cover the full dataset.

    pageSize stays at 100 — the upstream admin endpoints validate le=100."""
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


def _persona_keys(personas: str) -> list[str]:
    selected = [p.strip() for p in personas.split(",") if p.strip()]
    return [p for p in selected if p in PERSONA_ALIASES]


def _matches_persona(row_persona: str, keys: list[str]) -> bool:
    if not keys:
        return True
    raw = row_persona.lower()
    return any(alias in raw for key in keys for alias in PERSONA_ALIASES[key])


async def _user_persona_map(client, headers) -> dict[str, str]:
    """uid -> persona label from the admin users list (one upstream call)."""
    payload = await _get(client, headers, "/v1/admin/users", page=1, pageSize=100)
    out: dict[str, str] = {}
    for u in _rows(payload):
        uid = str(u.get("id") or u.get("uid") or "")
        if uid:
            out[uid] = str(u.get("primaryProfile") or u.get("activeProfile") or u.get("personas") or "")
    return out


def _persona_of(row: dict, uid_map: dict[str, str]) -> str:
    """Best-effort persona label for a row: direct field, then enriched _user,
    then a uid lookup against the users list."""
    for f in ("userPersona", "persona", "sellerPersona", "raterPersona", "referrerPersona",
              "advertiserPersona", "followerPersona", "instructorPersona", "learnerPersona"):
        v = row.get(f)
        if v:
            return str(v)
    u = row.get("_user")
    if isinstance(u, dict) and u.get("persona"):
        return str(u["persona"])
    for f in ("userId", "farmerId", "sellerId", "raterId", "referrerUid", "instructorId",
              "learnerId", "studentId", "vendorId", "uid"):
        uid = str(row.get(f) or "")
        if uid and uid in uid_map:
            return uid_map[uid]
    return ""


def _filter_persona(rows: list[dict], keys: list[str], uid_map: dict[str, str]) -> list[dict]:
    """Keep rows attributed to one of the selected personas. Rows with no
    persona attribution are excluded while a filter is active."""
    if not keys:
        return rows
    return [r for r in rows if _matches_persona(_persona_of(r, uid_map), keys)]


def _order_matches_persona(row: dict, keys: list[str], uid_map: dict[str, str]) -> bool:
    """Marketplace orders involve two parties — match either side."""
    if not keys:
        return True
    for f in ("sellerPersona", "buyerPersona"):
        if _matches_persona(str(row.get(f) or ""), keys):
            return True
    for f in ("sellerId", "buyerId"):
        if _matches_persona(uid_map.get(str(row.get(f) or ""), ""), keys):
            return True
    return False


@router.get("/ads-promotions")
async def ads_promotions(
    request: Request,
    personas: str = "",
    status: str = "",
    type: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    keys = _persona_keys(personas)
    fetched = await _fetch_all_pages(client, headers, "/v1/admin/ads")
    wide = [r for r in fetched if _matches_persona(str(r.get("advertiserPersona") or ""), keys)]
    rows = wide
    if status:
        rows = [r for r in rows if status.lower() in str(r.get("status", "")).lower()]
    if type:
        rows = [r for r in rows if type.lower() in str(r.get("targetType") or "").lower()]

    # 30d counters: upstream keeps cumulative counters per campaign, so the
    # 30d window is approximated by campaigns started within it (documented).
    recent = [r for r in wide if _in_last_days(r.get("startDate") or r.get("createdAt"), 30)]
    impressions = sum(int(r.get("impressions") or 0) for r in recent)
    clicks = sum(int(r.get("clicks") or 0) for r in recent)
    type_options = sorted({str(r.get("targetType")).strip() for r in wide if str(r.get("targetType") or "").strip()})
    return {
        "kpis": {
            "activeCampaigns": sum(1 for r in wide if str(r.get("status", "")).lower() == "active"),
            "impressions30d": impressions,
            "clicks30d": clicks,
            "ctrPct": round(clicks / impressions * 100, 1) if impressions else 0,
            "spend30d": round(sum(float(r.get("spentRupees") or 0) for r in recent), 0),
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
        "typeOptions": [{"value": t, "label": t} for t in type_options],
    }


@router.get("/agri-market")
async def agri_market(
    request: Request,
    personas: str = "",
    category: str = "",
    status: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    keys = _persona_keys(personas)

    analytics = await _get(client, headers, "/v1/admin/analytics/emarket")
    products_payload = await _get(client, headers, "/v1/admin/marketplace/products",
                                  page=page, pageSize=min(pageSize, 100))
    orders_payload = await _get(client, headers, "/v1/admin/marketplace/orders",
                                page=page, pageSize=min(pageSize, 100))
    products = _rows(products_payload)
    orders = _rows(orders_payload)
    uid_map = await _user_persona_map(client, headers) if keys else {}
    products = _filter_persona(products, keys, uid_map)
    orders = [r for r in orders if _order_matches_persona(r, keys, uid_map)]
    if category:
        products = [p for p in products if category.lower() in str(p.get("category", "")).lower()]
    if status:
        products = [p for p in products if status.lower() in str(p.get("status", "")).lower()]

    all_products = _filter_persona(
        _rows(await _get(client, headers, "/v1/admin/marketplace/products", page=1, pageSize=100)),
        keys, uid_map,
    )
    return {
        "kpis": {
            # GMV/orders/sellers/aov/returnRate are upstream analytics
            # aggregates — platform-wide, not persona-scoped.
            "gmv30d": analytics.get("gmv", 0),
            "orders30d": analytics.get("totalOrders", 0),
            "productsLive": sum(1 for p in all_products if str(p.get("status", "")).lower() == "live"),
            "sellersActive": analytics.get("totalSellers", 0),
            "aov": analytics.get("aov", 0),
            "returnRate": analytics.get("returnRate", 0),
        },
        "rows": products,
        "total": products_payload.get("total", len(products)),
        "page": page,
        "pageSize": pageSize,
        "tabsData": {
            "products": {"rows": products, "total": products_payload.get("total", len(products))},
            "orders": {"rows": orders, "total": orders_payload.get("total", len(orders))},
        },
    }


@router.get("/agriculture-news")
async def agriculture_news(
    request: Request,
    personas: str = "",
    category: str = "",
    language: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/content/news")
    rows = _rows(payload)
    # Audio items are news docs carrying TTS text upstream; this view is
    # news-only, so they are excluded.
    for r in rows:
        r["itemType"] = "audio" if r.get("audioText") else "news"
        r["views"] = r.get("views") or 0
        r["listens"] = r.get("listens") or 0
        r["likes"] = r.get("likes") or 0
        r["shares"] = r.get("shares") or 0
    rows = [r for r in rows if r["itemType"] != "audio"]
    if category:
        rows = [r for r in rows if category.lower() in str(r.get("category", "")).lower()]
    if language:
        rows = [r for r in rows if language.lower() in str(r.get("language", "")).lower()]
    # Items are platform content with no persona ownership; the persona chips
    # segment nothing here and stay inert by design (documented).
    published = [r for r in rows if str(r.get("status", "published")).lower() == "published"]
    return {
        "kpis": {
            "items30d": sum(1 for r in published if _in_last_days(r.get("timestamp") or r.get("createdAt"), 30)),
            "views": sum(int(r.get("views") or 0) for r in rows),
            "likes": sum(int(r.get("likes") or 0) for r in rows),
            "shares": sum(int(r.get("shares") or 0) for r in rows),
        },
        "rows": rows,
        "total": len(rows),
        "page": page,
        "pageSize": pageSize,
    }


_AI_MODULE_LABELS = {
    "courses_recommend": "Course Recommendation",
    "course_recommend": "Course Recommendation",
    "courses": "Course Recommendation",
    "mandi": "Mandi Advisory",
    "mandi_advisory": "Mandi Advisory",
    "weather": "Weather Advisory",
    "climate": "Weather Advisory",
    "crop": "Crop Advisory",
    "crop_plan": "Crop Advisory",
    "crop_doctor": "Crop Advisory",
    "disease": "Crop Advisory",
}


def _ai_module_label(slug: str) -> str:
    key = slug.strip().lower()
    if key in _AI_MODULE_LABELS:
        return _AI_MODULE_LABELS[key]
    return key.replace("_", " ").replace("-", " ").strip().title() or "—"


@router.get("/ai-analysis")
async def ai_analysis(
    request: Request,
    personas: str = "",
    module: str = "",
    failed: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    # The run log is anonymized upstream (no userId), so the persona filter
    # has nothing to match on and stays inert here by design.
    payload = await _get(client, headers, "/v1/admin/ai/analysis-runs",
                         module=module, failed=failed, page=page, pageSize=min(pageSize, 100))
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/ai/analysis-runs", page=1, pageSize=100))
    wide_30d = [r for r in wide if _in_last_days(r.get("at"), 30)]
    latencies = [float(r.get("latencyMs") or 0) for r in wide_30d]
    failures = [r for r in wide_30d if r.get("fallbackUsed") or (isinstance(r.get("answers"), dict) and r["answers"].get("error"))]
    modules: dict[str, int] = {}
    for r in wide_30d:
        key = str(r.get("module") or "—")
        modules[key] = modules.get(key, 0) + 1
    all_modules: dict[str, int] = {}
    for r in wide:
        key = str(r.get("module") or "—")
        all_modules[key] = all_modules.get(key, 0) + 1
    top_module = max(modules, key=modules.get) if modules else None
    analysis_types = [
        {"value": slug, "label": _ai_module_label(slug)}
        for slug, _ in sorted(all_modules.items(), key=lambda kv: (-kv[1], kv[0]))
    ]
    labelled_rows = [
        {**r, "moduleLabel": _ai_module_label(str(r.get("module") or "—"))}
        for r in rows
    ]
    by_module = _ai_run_breakdown(wide, wide_30d)
    return {
        "kpis": {
            "runs30d": len(wide_30d),
            "uniqueUsers": None,  # the run log is anonymized upstream (no userId)
            "avgLatencyMs": round(sum(latencies) / len(latencies)) if latencies else None,
            "failureRate": round(len(failures) / len(wide_30d) * 100) if wide_30d else 0,
            "topModule": top_module,
            "topModuleLabel": _ai_module_label(top_module) if top_module else None,
        },
        "analysisTypes": analysis_types,
        "byModule": by_module,
        "rows": labelled_rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


def _ai_run_failed(r: dict) -> bool:
    if r.get("fallbackUsed"):
        return True
    answers = r.get("answers")
    return isinstance(answers, dict) and bool(answers.get("error"))


def _ai_run_breakdown(runs: list[dict], runs_30d: list[dict]) -> list[dict]:
    """Per-module stats over the full run set: totals, 30d, failures, latency, confidence."""
    def _bucket(rows: list[dict]) -> dict[str, dict]:
        out: dict[str, dict] = {}
        for r in rows:
            key = str(r.get("module") or "—")
            b = out.setdefault(key, {"module": key, "runs": 0, "failures": 0,
                                     "latencySum": 0.0, "latencyN": 0,
                                     "confidenceSum": 0.0, "confidenceN": 0})
            b["runs"] += 1
            if _ai_run_failed(r):
                b["failures"] += 1
            if r.get("latencyMs") is not None:
                b["latencySum"] += float(r.get("latencyMs") or 0)
                b["latencyN"] += 1
            if r.get("confidence") is not None:
                b["confidenceSum"] += float(r.get("confidence") or 0)
                b["confidenceN"] += 1
        return out

    full, recent = _bucket(runs), _bucket(runs_30d)
    out = []
    for key, b in full.items():
        lat_n, conf_n = b["latencyN"], b["confidenceN"]
        out.append({
            "module": key,
            "label": _ai_module_label(key),
            "runs": b["runs"],
            "runs30d": recent.get(key, {}).get("runs", 0),
            "failures": b["failures"],
            "avgLatencyMs": round(b["latencySum"] / lat_n) if lat_n else None,
            "avgConfidence": round(b["confidenceSum"] / conf_n, 2) if conf_n else None,
        })
    out.sort(key=lambda x: (-x["runs"], x["label"]))
    return out


@router.get("/ai-analysis/users/{user_id}/decisions")
async def ai_analysis_user_decisions(
    request: Request,
    user_id: str,
    feature: str = "",
):
    """Per-user AI decision log for the admin PDF report.

    Proxies the farmer-360 AI analytics surface (it accepts any user id) over
    the user's own `users/{id}/ai_decisions` subcollection, enriches it with
    the user brief, and computes the summary tables the report renders.
    Upstream caps the log read at 100 docs.
    """
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, f"/v1/admin/farmers/{user_id}/ai-analytics/decisions",
                         feature=feature, page=1, limit=100)
    rows = payload.get("decisions") or []
    brief: dict = {"id": user_id, "name": "", "phone": "", "personas": []}
    try:
        up = await _get(client, headers, f"/v1/admin/users/{user_id}/summary")
        u = up.get("data") or up
        if isinstance(u, dict):
            brief.update({
                "name": u.get("full_name") or u.get("name") or "",
                "phone": u.get("phone") or "",
                "personas": u.get("personas") or [],
            })
    except HTTPException:
        pass  # user summary unavailable — report still works, header shows id
    rows_30d = [r for r in rows if _in_last_days(r.get("at") or r.get("timestamp") or r.get("createdAt"), 30)]
    confs = [float(r.get("confidence") or 0) for r in rows if r.get("confidence") is not None]
    feature_buckets: dict[str, dict] = {}
    for r in rows:
        key = str(r.get("feature") or r.get("module") or "—")
        b = feature_buckets.setdefault(key, {"feature": key, "runs": 0, "runs30d": 0, "failures": 0,
                                             "confidenceSum": 0.0, "confidenceN": 0})
        b["runs"] += 1
        if _in_last_days(r.get("at") or r.get("timestamp") or r.get("createdAt"), 30):
            b["runs30d"] += 1
        if _ai_run_failed(r):
            b["failures"] += 1
        if r.get("confidence") is not None:
            b["confidenceSum"] += float(r.get("confidence") or 0)
            b["confidenceN"] += 1
    by_feature = [
        {
            "feature": b["feature"],
            "runs": b["runs"],
            "runs30d": b["runs30d"],
            "failures": b["failures"],
            "avgConfidence": round(b["confidenceSum"] / b["confidenceN"], 2) if b["confidenceN"] else None,
        }
        for b in feature_buckets.values()
    ]
    by_feature.sort(key=lambda x: (-x["runs"], x["feature"]))
    return {
        "user": brief,
        "kpis": {
            "total": len(rows),
            "runs30d": len(rows_30d),
            "failures": sum(1 for r in rows if _ai_run_failed(r)),
            "avgConfidence": round(sum(confs) / len(confs), 2) if confs else None,
            "features": len(by_feature),
        },
        "byFeature": by_feature,
        "rows": rows,
        "total": len(rows),
    }


async def _enrich_users(client, headers, rows: list[dict], id_key: str) -> None:
    """Attach user names/personas for the id key present on each row."""
    ids = {str(r[id_key]) for r in rows if r.get(id_key)}
    briefs: dict[str, dict] = {}
    for uid in ids:
        try:
            payload = await _get(client, headers, f"/v1/admin/users/{uid}/summary")
        except HTTPException:
            continue
        user = payload.get("data") or payload
        if isinstance(user, dict):
            briefs[uid] = {"name": user.get("full_name") or user.get("name") or "", "persona": user.get("personas") or ""}
    for r in rows:
        uid = str(r.get(id_key) or "")
        if uid and uid in briefs:
            r["_user"] = briefs[uid]


@router.get("/ai-crop-scanner")
async def ai_crop_scanner(
    request: Request,
    personas: str = "",
    crop: str = "",
    issue: str = "",
    flag: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/advisory/scans", page=page, pageSize=min(pageSize, 100))
    rows = _rows(payload)
    await _enrich_users(client, headers, rows, "farmerId")
    keys = _persona_keys(personas)
    uid_map = await _user_persona_map(client, headers) if keys else {}
    rows = _filter_persona(rows, keys, uid_map)
    if crop:
        rows = [r for r in rows if crop.lower() in str(r.get("crop") or r.get("plotId") or "").lower()]
    if issue:
        rows = [r for r in rows if issue.lower() in str((r.get("diagnosis") or {}).get("label") if isinstance(r.get("diagnosis"), dict) else r.get("diagnosis") or "").lower()]
    if flag == "low":
        rows = [r for r in rows if r.get("lowConfidence")]
    elif flag == "wrong":
        rows = [r for r in rows if r.get("adminFlag")]

    wide = _filter_persona(
        _rows(await _get(client, headers, "/v1/admin/advisory/scans", page=1, pageSize=100)),
        keys, uid_map,
    )
    wide_30d = [r for r in wide if _in_last_days(r.get("createdAt"), 30)]
    issue_counts: dict[str, int] = {}
    for r in wide_30d:
        d = r.get("diagnosis")
        label = str(d.get("label") if isinstance(d, dict) else d or "—")
        issue_counts[label] = issue_counts.get(label, 0) + 1
    top_issue = max(issue_counts, key=issue_counts.get) if issue_counts else None
    return {
        "kpis": {
            "scans30d": len(wide_30d),
            "uniqueUsers": len({str(r.get("farmerId")) for r in wide_30d if r.get("farmerId")}),
            "topIssue": top_issue,
            "lowConfPct": round(sum(1 for r in wide_30d if r.get("lowConfidence")) / len(wide_30d) * 100) if wide_30d else 0,
            "flaggedWrongPct": round(sum(1 for r in wide_30d if r.get("adminFlag")) / len(wide_30d) * 100) if wide_30d else 0,
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/climate")
async def climate(
    request: Request,
    personas: str = "",
    state: str = "",
    district: str = "",
    type: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/climate/lookups",
                         state=state, district=district, type=type, page=page, pageSize=pageSize)
    rows = _rows(payload)
    keys = _persona_keys(personas)
    uid_map = await _user_persona_map(client, headers) if keys else {}
    rows = _filter_persona(rows, keys, uid_map)
    wide = _filter_persona(
        _rows(await _get(client, headers, "/v1/admin/climate/lookups", page=1, pageSize=100)),
        keys, uid_map,
    )
    wide_30d = [r for r in wide if _in_last_days(r.get("at"), 30)]
    regions = {f"{r.get('state', '')}/{r.get('district', '')}" for r in wide_30d if r.get("state") or r.get("district")}
    region_counts: dict[str, int] = {}
    for r in wide_30d:
        key = str(r.get("district") or r.get("state") or "—")
        region_counts[key] = region_counts.get(key, 0) + 1
    top_region = max(region_counts, key=region_counts.get) if region_counts else None
    return {
        "kpis": {
            "lookups30d": len(wide_30d),
            "regionsCovered": len(regions),
            "uniqueUsers": len({str(r.get("userId")) for r in wide_30d if r.get("userId")}),
            "alertViews": sum(1 for r in wide_30d if r.get("dataType") == "alert"),
            "topRegion": top_region,
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/coins-rewards")
async def coins_rewards(
    request: Request,
    personas: str = "",
    entry_type: str = "",
    source: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)

    users_payload = await _get(client, headers, "/v1/admin/users", page=1, pageSize=100)
    users = _rows(users_payload)
    ledger_payload = await _get(client, headers, "/v1/admin/gamification/ledger", page=1, pageSize=100)
    ledger = _rows(ledger_payload)
    keys = _persona_keys(personas)
    uid_map = {str(u.get("id") or ""): str(u.get("primaryProfile") or u.get("activeProfile") or "") for u in users}
    ledger = _filter_persona(ledger, keys, uid_map)

    # Balances: per-user totals from the merged system ledger.
    balances: dict[str, dict] = {}
    for e in ledger:
        uid = str(e.get("userId") or "")
        if not uid:
            continue
        b = balances.setdefault(uid, {"earned": 0, "spent": 0, "lastActivity": ""})
        amount = int(e.get("amount") or 0)
        if amount >= 0:
            b["earned"] += amount
        else:
            b["spent"] += -amount
        ts = str(e.get("at") or e.get("createdAt") or "")
        if ts > b["lastActivity"]:
            b["lastActivity"] = ts
    balance_rows = []
    for u in users:
        uid = str(u.get("id") or "")
        b = balances.get(uid, {"earned": 0, "spent": 0, "lastActivity": ""})
        balance_rows.append({
            "userId": uid,
            "name": u.get("name", ""),
            "persona": u.get("primaryProfile") or u.get("activeProfile") or "",
            "balance": int(u.get("agriCoins") or 0),
            "lifetimeEarned": b["earned"],
            "lifetimeSpent": b["spent"],
            "lastActivity": b["lastActivity"],
        })
    balance_rows = _filter_persona(balance_rows, keys, uid_map)

    ledger_rows = ledger
    if entry_type == "credit":
        ledger_rows = [e for e in ledger_rows if int(e.get("amount") or 0) >= 0]
    elif entry_type == "debit":
        ledger_rows = [e for e in ledger_rows if int(e.get("amount") or 0) < 0]
    elif entry_type == "adjustment":
        ledger_rows = [e for e in ledger_rows if "admin" in str(e.get("source", "")).lower()]
    if source:
        ledger_rows = [e for e in ledger_rows if source.lower() in str(e.get("source", "")).lower()]

    in_circulation = sum(r["balance"] for r in balance_rows)
    earned_30d = sum(int(e.get("amount") or 0) for e in ledger if int(e.get("amount") or 0) > 0 and _in_last_days(e.get("at") or e.get("createdAt"), 30))
    spent_30d = sum(-int(e.get("amount") or 0) for e in ledger if int(e.get("amount") or 0) < 0 and _in_last_days(e.get("at") or e.get("createdAt"), 30))
    adjustments_30d = sum(1 for e in ledger if "admin" in str(e.get("source", "")).lower()
                          and _in_last_days(e.get("at") or e.get("createdAt"), 30))
    return {
        "kpis": {
            "inCirculation": in_circulation,
            "earned30d": earned_30d,
            "spent30d": spent_30d,
            "liabilityRupees": None,  # no official coin->rupee conversion upstream
            "adjustments30d": adjustments_30d,
        },
        "rows": ledger_rows[:pageSize],
        "total": len(ledger_rows),
        "page": page,
        "pageSize": pageSize,
        "tabsData": {
            "ledger": {"rows": ledger_rows, "total": len(ledger_rows)},
            "balances": {"rows": balance_rows, "total": len(balance_rows)},
        },
    }


@router.get("/courses")
async def courses_common(
    request: Request,
    personas: str = "",
    category: str = "",
    status: str = "",
    course: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    courses_payload = await _get(client, headers, "/v1/admin/gurukul/courses",
                                 status=status, page=page, pageSize=pageSize)
    courses = _rows(courses_payload)
    if category:
        courses = [c for c in courses if category.lower() in str(c.get("category", "")).lower()]
    enrollments_payload = await _get(client, headers, "/v1/admin/gurukul/enrollments",
                                     course=course, page=page, pageSize=min(pageSize, 100))
    enrollments = _rows(enrollments_payload)
    # Courses match on the instructor's persona, enrollments on the learner's.
    keys = _persona_keys(personas)
    uid_map = await _user_persona_map(client, headers) if keys else {}
    courses = _filter_persona(courses, keys, uid_map)
    enrollments = _filter_persona(enrollments, keys, uid_map)
    wide_e = _filter_persona(
        _rows(await _get(client, headers, "/v1/admin/gurukul/enrollments", page=1, pageSize=100)),
        keys, uid_map,
    )
    wide_c = _filter_persona(
        _rows(await _get(client, headers, "/v1/admin/gurukul/courses", page=1, pageSize=100)),
        keys, uid_map,
    )
    certificates = _filter_persona(
        _rows(await _get(client, headers, "/v1/admin/gurukul/certificates", page=page, pageSize=min(pageSize, 100))),
        keys, uid_map,
    )

    # Course picker (Enrollments tab filter): id → title options + row enrichment.
    course_titles = {
        str(c.get("id") or c.get("courseId") or ""): str(c.get("title") or "")
        for c in wide_c
    }
    course_options = [
        {"value": cid, "label": title or cid}
        for cid, title in sorted(course_titles.items(), key=lambda kv: (kv[1] or kv[0]).lower())
        if cid
    ]
    for e in enrollments:
        e["courseTitle"] = course_titles.get(str(e.get("courseId") or ""), "")

    if course:
        # Narrow every tab to the picked course: exact id match or title contains.
        needle = course.lower()
        courses = [
            c for c in courses
            if needle in str(c.get("id", "")).lower() or needle in str(c.get("title", "")).lower()
        ]
        enrollments = [e for e in enrollments if needle in str(e.get("courseId", "")).lower()
                       or needle in str(e.get("courseTitle", "")).lower()]
        certificates = [
            c for c in certificates
            if needle in str(c.get("courseId", "")).lower()
            or needle in str(c.get("courseTitle", "")).lower()
        ]

    pending_certs = sum(1 for c in certificates if c.get("certificateStatus") == "pending_admin")

    enrolled_30d = [e for e in wide_e if _in_last_days(e.get("createdAt") or e.get("enrolledAt"), 30)]
    completed_30d = [e for e in wide_e if e.get("isCompleted") and _in_last_days(e.get("completedAt"), 30)]
    completed_all = [e for e in wide_e if e.get("isCompleted")]
    def _money(e: dict) -> float:
        for k in ("amountRupees", "priceRupees", "paidRupees"):
            if isinstance(e.get(k), (int, float)):
                return float(e[k])
        return 0.0
    revenue_30d = sum(_money(e) for e in enrolled_30d)
    return {
        "kpis": {
            "coursesLive": sum(1 for c in wide_c if str(c.get("status", "")).lower() in ("published", "live", "active")),
            "pendingApproval": sum(1 for c in wide_c if "pending" in str(c.get("status", "")).lower()),
            "enrollments30d": len(enrolled_30d),
            "completions30d": len(completed_30d),
            "completionRate": round(len(completed_all) / len(wide_e) * 100) if wide_e else 0,
            "revenue30d": round(revenue_30d, 0),
            "pendingCertificates": pending_certs,
        },
        "courseOptions": course_options,
        "rows": courses,
        "total": courses_payload.get("total", len(courses)),
        "page": page,
        "pageSize": pageSize,
        "tabsData": {
            "courses": {"rows": courses, "total": courses_payload.get("total", len(courses))},
            "enrollments": {"rows": enrollments, "total": enrollments_payload.get("total", len(enrollments))},
            "certificates": {"rows": certificates, "total": len(certificates)},
        },
    }


@router.get("/government-schemes")
async def government_schemes(
    request: Request,
    personas: str = "",
    category: str = "",
    level: str = "",
    status: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    schemes_payload = await _get(client, headers, "/v1/admin/schemes",
                                 category=category, level=level, page=page, pageSize=pageSize)
    schemes = _rows(schemes_payload)
    applications_payload = await _get(client, headers, "/v1/admin/schemes/applications",
                                      status=status, page=page, pageSize=min(pageSize, 100))
    applications = _rows(applications_payload)
    # The schemes catalog is platform content; the persona filter applies to
    # the applications tab (via the applicant's uid) and its KPIs.
    keys = _persona_keys(personas)
    uid_map = await _user_persona_map(client, headers) if keys else {}
    applications = _filter_persona(applications, keys, uid_map)
    wide_s = _rows(await _get(client, headers, "/v1/admin/schemes", page=1, pageSize=100))
    wide_a = _filter_persona(
        _rows(await _get(client, headers, "/v1/admin/schemes/applications", page=1, pageSize=100)),
        keys, uid_map,
    )
    wide_a_30d = [a for a in wide_a if _in_last_days(a.get("submittedAt"), 30)]
    by_status: dict[str, int] = {}
    for a in wide_a:
        key = str(a.get("status") or "—")
        by_status[key] = by_status.get(key, 0) + 1
    top_scheme = None
    if wide_a:
        counts: dict[str, int] = {}
        for a in wide_a:
            key = str(a.get("schemeName") or a.get("schemeId") or "—")
            counts[key] = counts.get(key, 0) + 1
        top_scheme = max(counts, key=counts.get)
    return {
        "kpis": {
            "schemesListed": len(wide_s),
            "applications30d": len(wide_a_30d),
            "applicationsByStatus": by_status,
            "assistViews30d": 0,  # not logged upstream yet (backend-team item)
            "topScheme": top_scheme,
        },
        "rows": schemes,
        "total": schemes_payload.get("total", len(schemes)),
        "page": page,
        "pageSize": pageSize,
        "tabsData": {
            "schemes": {"rows": schemes, "total": schemes_payload.get("total", len(schemes))},
            "applications": {"rows": applications, "total": applications_payload.get("total", len(applications))},
        },
    }


@router.post("/government-schemes")
async def create_government_scheme(request: Request, body: dict):
    """Add a scheme to the global catalog — visible to every persona in the app.

    Forwards to the upstream audited create (X-Audit-Reason mandatory) and
    records the action in the gateway-local audit trail as well.
    """
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _post(client, headers, "/v1/admin/schemes", body)
    scheme = payload.get("scheme") or {}
    reason = request.headers.get("x-audit-reason") or ""
    audit.record(
        module="common",
        target=str(scheme.get("id") or ""),
        action="scheme_create",
        reason=reason,
        ip=request.client.host if request.client else None,
    )
    return payload


@router.post("/agriculture-news")
async def create_agriculture_news(request: Request, body: dict):
    """Publish a news item — visible in the News hub of every persona.

    Forwards to the upstream audited create (X-Audit-Reason mandatory) and
    records the action in the gateway-local audit trail as well.
    """
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _post(client, headers, "/v1/admin/content/news", body)
    news = payload.get("news") or {}
    audit.record(
        module="common",
        target=str(news.get("id") or ""),
        action="news_create",
        reason=request.headers.get("x-audit-reason") or "",
        ip=request.client.host if request.client else None,
    )
    return payload


@router.get("/invite-earn")
async def invite_earn(
    request: Request,
    personas: str = "",
    reward_status: str = "",
    flagged: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    attrs_payload = await _get(client, headers, "/v1/admin/referrals/attributions",
                               status=reward_status, flagged=flagged, page=page, pageSize=min(pageSize, 100))
    attrs = _rows(attrs_payload)
    wide = _rows(await _get(client, headers, "/v1/admin/referrals/attributions", page=1, pageSize=100))
    referrals_agg = _rows(await _get(client, headers, "/v1/admin/users", page=1, pageSize=100))
    # Referrer-side matching (the persona column shown on this view).
    keys = _persona_keys(personas)
    uid_map = {str(u.get("id") or ""): str(u.get("primaryProfile") or u.get("activeProfile") or "") for u in referrals_agg}
    attrs = _filter_persona(attrs, keys, uid_map)
    wide = _filter_persona(wide, keys, uid_map)
    wide_30d = [a for a in wide if _in_last_days(a.get("createdAt"), 30)]
    # Chain tab: single-level upstream — aggregate per root referrer.
    chains: dict[str, dict] = {}
    for a in wide:
        root = str(a.get("referrerUid") or "")
        c = chains.setdefault(root, {"rootReferrer": a.get("referrerName") or root, "depth": 1,
                                     "signups": 0, "credited": 0, "flagged": False})
        c["signups"] += 1
        if a.get("credited"):
            c["credited"] += 1
        if a.get("fraudFlag"):
            c["flagged"] = True
    chain_rows = sorted(chains.values(), key=lambda c: c["signups"], reverse=True)
    referrer_counts: dict[str, int] = {}
    for a in wide_30d:
        key = str(a.get("referrerName") or a.get("referrerUid") or "—")
        referrer_counts[key] = referrer_counts.get(key, 0) + 1
    top_referrer = max(referrer_counts, key=referrer_counts.get) if referrer_counts else None
    rewards_paid = 0
    fraud_open = 0
    try:
        fraud_payload = await _get(client, headers, "/v1/admin/referral-fraud")
        fraud_open = len(fraud_payload.get("fraudHolds") or [])
    except HTTPException:
        fraud_open = 0
    return {
        "kpis": {
            "referrals30d": len(wide_30d),
            "signups30d": sum(1 for a in wide_30d if a.get("credited")),
            "rewardsPaid": rewards_paid,  # aggregate coin awards are per-referrer upstream; ledger sums live in Coins
            "fraudFlagsOpen": fraud_open,
            "topReferrer": top_referrer,
        },
        "rows": attrs,
        "total": attrs_payload.get("total", len(attrs)),
        "page": page,
        "pageSize": pageSize,
        "tabsData": {
            "referrals": {"rows": attrs, "total": attrs_payload.get("total", len(attrs))},
            "chains": {"rows": chain_rows, "total": len(chain_rows)},
        },
    }


@router.get("/my-diary")
async def my_diary(
    request: Request,
    personas: str = "",
    hasPhotos: str = "",
    user: str = "",
    search: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    # Sensitive-content access pattern: every page view is written to the
    # audit trail (doc/05-common-features/05-11 acceptance criteria).
    from app import audit as _audit
    _audit.record(
        module="common/my-diary",
        target="page",
        action="view",
        reason="sensitive content access",
        ip=request.client.host if request.client else None,
    )
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/diary/entries",
                         hasPhotos=hasPhotos, user=user, search=search,
                         page=page, pageSize=min(pageSize, 100))
    rows = _rows(payload)
    keys = _persona_keys(personas)
    uid_map = await _user_persona_map(client, headers) if keys else {}
    rows = _filter_persona(rows, keys, uid_map)
    wide = _filter_persona(
        _rows(await _get(client, headers, "/v1/admin/diary/entries", page=1, pageSize=100)),
        keys, uid_map,
    )
    wide_30d = [r for r in wide if _in_last_days(r.get("date") or r.get("createdAt"), 30)]
    diarists = {str(r.get("userId")) for r in wide_30d if r.get("userId")}
    return {
        "kpis": {
            "entries30d": len(wide_30d),
            "activeDiarists": len(diarists),
            "withPhotos": sum(1 for r in wide_30d if r.get("photos")),
            "avgPerUser": round(len(wide_30d) / len(diarists), 1) if diarists else 0,
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/my-land-records")
async def my_land_records(
    request: Request,
    personas: str = "",
    status: str = "",
    district: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    # The console view is admin-added records only (uploadedByAdmin marker);
    # user/DigiLocker uploads and listing attachments stay in the per-user KYC
    # surfaces upstream.
    payload = await _get(client, headers, "/v1/admin/land-records/documents",
                         status=status, district=district, adminOnly="true", page=page, pageSize=pageSize)
    rows = _rows(payload)
    keys = _persona_keys(personas)
    uid_map = await _user_persona_map(client, headers) if keys else {}
    rows = _filter_persona(rows, keys, uid_map)
    wide = _filter_persona(
        _rows(await _get(client, headers, "/v1/admin/land-records/documents", adminOnly="true", page=1, pageSize=100)),
        keys, uid_map,
    )
    verified = [r for r in wide if r.get("status") == "verified"]
    turnarounds = []
    for r in verified:
        up, done = _parse_dt(r.get("uploadedAt")), _parse_dt(r.get("verifiedAt"))
        if up and done:
            turnarounds.append((done - up).total_seconds() / 86400)
    return {
        "kpis": {
            "uploaded": len(wide),
            "verified": len(verified),
            "pending": sum(1 for r in wide if r.get("status") == "pending"),
            "rejected": sum(1 for r in wide if r.get("status") == "rejected"),
            "avgTurnaroundDays": round(sum(turnarounds) / len(turnarounds), 1) if turnarounds else None,
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/profit-loss")
async def profit_loss(
    request: Request,
    personas: str = "",
    entry_type: str = "",
    period: str = "",
    date_from: str = "",
    date_to: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/diary/entries", page=1, pageSize=100)
    entries = [r for r in _rows(payload) if str(r.get("type", "")).lower() in ("income", "expense")]
    keys = _persona_keys(personas)
    uid_map = await _user_persona_map(client, headers) if keys else {}
    entries = _filter_persona(entries, keys, uid_map)
    if entry_type in ("income", "expense"):
        entries = [r for r in entries if str(r.get("type", "")).lower() == entry_type]

    # KPI cards are fixed "last 30 days" windows — computed on the
    # persona/type-scoped set, BEFORE the period/date filters, so the
    # headline numbers stay stable when any date filter is selected.
    last_30d = [r for r in entries if _in_last_days(r.get("date") or r.get("createdAt"), 30)]
    income_30d = sum(float(r.get("amount") or 0) for r in last_30d if str(r.get("type", "")).lower() == "income")
    expense_30d = sum(float(r.get("amount") or 0) for r in last_30d if str(r.get("type", "")).lower() == "expense")
    per_user: dict[str, float] = {}
    for r in last_30d:
        amt = float(r.get("amount") or 0)
        signed = amt if str(r.get("type", "")).lower() == "income" else -amt
        per_user[str(r.get("userId") or "")] = per_user.get(str(r.get("userId") or ""), 0.0) + signed
    profitable = sum(1 for v in per_user.values() if v > 0)
    kpis = {
        "entries30d": len(last_30d),
        "income30d": round(income_30d, 0),
        "expense30d": round(expense_30d, 0),
        "net30d": round(income_30d - expense_30d, 0),
        "profitableUsersPct": round(profitable / len(per_user) * 100) if per_user else 0,
    }

    if period:
        entries = [r for r in entries if str(r.get("date", "")).startswith(period)]
    entries.sort(key=lambda r: r.get("date") or r.get("createdAt", ""), reverse=True)

    # Date-range filter: the entries table AND the summaries tab respect it.
    if date_from or date_to:
        entries = [
            r for r in entries
            if _day_in_range(r.get("date") or r.get("createdAt"), date_from, date_to)
        ]

    # Summaries tab: per user per month (over the date-ranged set).
    summaries: dict[tuple, dict] = {}
    for r in entries:
        month = str(r.get("date", ""))[:7] or "—"
        key = (str(r.get("userId") or ""), month)
        s = summaries.setdefault(key, {
            "userId": key[0], "userName": r.get("userName", ""), "userPersona": r.get("userPersona", ""),
            "period": month, "income": 0.0, "expense": 0.0, "entries": 0,
        })
        amount = float(r.get("amount") or 0)
        if str(r.get("type", "")).lower() == "income":
            s["income"] += amount
        else:
            s["expense"] += amount
        s["entries"] += 1
    summary_rows = list(summaries.values())
    for s in summary_rows:
        s["income"] = round(s["income"], 2)
        s["expense"] = round(s["expense"], 2)
        s["net"] = round(s["income"] - s["expense"], 2)
    summary_rows.sort(key=lambda s: (s["period"], s["userName"]), reverse=True)

    return {
        "kpis": kpis,
        "rows": entries[:pageSize],
        "total": len(entries),
        "page": page,
        "pageSize": pageSize,
        "tabsData": {
            "entries": {"rows": entries, "total": len(entries)},
            "summaries": {"rows": summary_rows, "total": len(summary_rows)},
        },
    }


def _day_in_range(value, date_from: str, date_to: str) -> bool:
    """Inclusive YYYY-MM-DD range test on a row date (rows without a date
    fall out of a ranged view — they cannot be placed on the timeline)."""
    day = str(value or "")[:10]
    if not day:
        return False
    if date_from and day < date_from[:10]:
        return False
    if date_to and day > date_to[:10]:
        return False
    return True


@router.get("/ratings-reviews")
async def ratings_reviews(
    request: Request,
    personas: str = "",
    stars: str = "",
    flagged: str = "",
    status: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    params: dict = {"page": page, "pageSize": min(pageSize, 100)}
    if stars:
        params["stars"] = stars
    if flagged:
        params["flagged"] = flagged
    if status:
        params["status"] = status
    payload = await _get(client, headers, "/v1/admin/ratings", **params)
    rows = _rows(payload)
    # Reviewer-side matching (raterPersona); the reviewee stays visible as context.
    keys = _persona_keys(personas)
    uid_map = await _user_persona_map(client, headers) if keys else {}
    rows = _filter_persona(rows, keys, uid_map)
    wide = _filter_persona(
        _rows(await _get(client, headers, "/v1/admin/ratings", page=1, pageSize=100)),
        keys, uid_map,
    )
    wide_30d = [r for r in wide if _in_last_days(r.get("createdAt"), 30)]
    ratings_vals = [int(r.get("stars") or 0) for r in wide_30d]
    return {
        "kpis": {
            "reviews30d": len(wide_30d),
            "avgRating": round(sum(ratings_vals) / len(ratings_vals), 1) if ratings_vals else None,
            "oneStarPct": round(sum(1 for s in ratings_vals if s == 1) / len(ratings_vals) * 100) if ratings_vals else 0,
            "flaggedOpen": sum(1 for r in wide if r.get("flagged") and r.get("status") != "removed"),
            "removed30d": sum(1 for r in wide_30d if r.get("status") == "removed"),
        },
        "rows": rows,
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/saved-following")
async def saved_following(
    request: Request,
    personas: str = "",
    item_type: str = "",
    page: int = 1,
    pageSize: int = 50,
):
    client = get_http(request)
    headers = pass_through_headers(request)
    saved_payload = await _get(client, headers, "/v1/admin/saved/items",
                               item_type=item_type, page=page, pageSize=min(pageSize, 100))
    saved = _rows(saved_payload)
    following_payload = await _get(client, headers, "/v1/admin/vyapari/connections",
                                   page=page, pageSize=min(pageSize, 100))
    following = _rows(following_payload)
    # Saved rows match the saver; following rows match the follower.
    keys = _persona_keys(personas)
    uid_map = await _user_persona_map(client, headers) if keys else {}
    saved = _filter_persona(saved, keys, uid_map)
    following = _filter_persona(following, keys, uid_map)
    wide_s = _filter_persona(
        _rows(await _get(client, headers, "/v1/admin/saved/items", page=1, pageSize=100)),
        keys, uid_map,
    )
    wide_s_30d = [r for r in wide_s if _in_last_days(r.get("savedAt"), 30)]
    wide_f = _filter_persona(
        _rows(await _get(client, headers, "/v1/admin/vyapari/connections", page=1, pageSize=100)),
        keys, uid_map,
    )
    wide_f_30d = [r for r in wide_f if _in_last_days(r.get("connectedAt"), 30)]
    type_counts: dict[str, int] = {}
    for r in wide_s_30d:
        key = str(r.get("itemType") or "—")
        type_counts[key] = type_counts.get(key, 0) + 1
    followed_counts: dict[str, int] = {}
    for r in wide_f_30d:
        key = str(r.get("targetName") or r.get("targetId") or "—")
        followed_counts[key] = followed_counts.get(key, 0) + 1
    return {
        "kpis": {
            "saves30d": len(wide_s_30d),
            "follows30d": len(wide_f_30d),
            "uniqueSavers": len({str(r.get("userId")) for r in wide_s_30d if r.get("userId")}),
            "mostSavedType": max(type_counts, key=type_counts.get) if type_counts else None,
            "mostFollowed": max(followed_counts, key=followed_counts.get) if followed_counts else None,
        },
        "rows": saved,
        "total": saved_payload.get("total", len(saved)),
        "page": page,
        "pageSize": pageSize,
        "tabsData": {
            "saved": {"rows": saved, "total": saved_payload.get("total", len(saved))},
            "following": {"rows": following, "total": following_payload.get("total", len(following))},
        },
    }
