"""Module 04.01 — Persona: Agri Market Seller (read + export).

Data sources are the upstream admin marketplace endpoints. Views without an
admin API upstream (enquiries, quotations, offers, stock) are declared here so
the SPA can render an honest unavailable state instead of fabricating rows.
"""

import asyncio

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response

from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api", tags=["marketplace"])

PRODUCT_PARAMS = ("category", "status", "search", "page", "pageSize")
ORDER_PARAMS = ("status", "paymentStatus", "search", "page", "pageSize")
AMS_PROFILE = "agrimarketseller"


async def _get_json(client, path, headers, params=None):
    resp = await client.get(path, headers=headers, params=params)
    if resp.status_code >= 400:
        raise RuntimeError(f"upstream {path} returned {resp.status_code}")
    return resp.json()


def _rows(payload) -> list[dict]:
    data = (payload or {}).get("data") or (payload or {}).get("items") or []
    return [r for r in data if isinstance(r, dict)]


async def _fetch_all_pages(client, headers, path: str, max_pages: int = 20) -> list[dict]:
    rows: list[dict] = []
    page = 1
    while page <= max_pages:
        payload = await _get_json(client, path, headers, params={"page": page, "pageSize": 100})
        batch = _rows(payload)
        rows.extend(batch)
        total = payload.get("total")
        if not batch or (isinstance(total, int) and len(rows) >= total) or len(batch) < 100:
            break
        page += 1
    return rows


def _is_ams_user(user: dict) -> bool:
    roles = {
        str(user.get(k) or "").lower()
        for k in ("primaryProfile", "activeProfile", "primaryRole", "role")
    }
    linked = user.get("linkedProfiles") or user.get("roles") or user.get("profiles") or []
    if isinstance(linked, list):
        for item in linked:
            if isinstance(item, dict):
                roles.add(str(item.get("role") or item.get("persona") or "").lower())
            else:
                roles.add(str(item or "").lower())
    return AMS_PROFILE in roles


def _normalize_product(doc: dict, user_by_id: dict, shop_by_uid: dict) -> dict:
    seller_id = str(doc.get("sellerId") or "")
    shop = shop_by_uid.get(seller_id) or {}
    user = user_by_id.get(seller_id) or {}
    raw_stock = doc.get("stock") if doc.get("stock") is not None else doc.get("stockQty")
    stock = float(raw_stock) if isinstance(raw_stock, (int, float)) else 0.0
    if stock.is_integer():
        stock = int(stock)
    low_at = doc.get("lowStockThreshold")
    status = str(doc.get("status") or "active").lower()
    if stock <= 0:
        stock_state = "out_of_stock"
    elif isinstance(low_at, (int, float)) and stock <= low_at:
        stock_state = "low_stock"
    else:
        stock_state = "in_stock"
    price = doc.get("discountedPrice")
    if price is None:
        price = doc.get("price") if doc.get("price") is not None else doc.get("mrp")
    title = doc.get("title") or doc.get("name") or ""
    return {
        **doc,
        "name": doc.get("name") or title,
        "title": title,
        "price": price,
        "stock": stock,
        "stockQty": stock,
        "status": status,
        "stockState": stock_state,
        "shopName": doc.get("shopName") or shop.get("shopName") or "",
        "sellerName": doc.get("sellerName") or shop.get("ownerName") or user.get("name") or "",
        "sellerPhone": shop.get("ownerPhone") or user.get("phone") or "",
        "createdAt": doc.get("createdAt") or doc.get("listedAt") or "",
    }


async def _ams_products(client, headers) -> tuple[list[dict], dict[str, dict], dict[str, dict]]:
    shops_raw, users_raw, products_raw = await asyncio.gather(
        _get_json(client, "/v1/admin/ams/shops", headers),
        _fetch_all_pages(client, headers, "/v1/admin/users"),
        _fetch_all_pages(client, headers, "/v1/admin/marketplace/products"),
    )
    shops = {str(s["id"]): s for s in _rows(shops_raw) if s.get("id")}
    users = {str(u["id"]): u for u in users_raw if u.get("id")}
    ams_uids = {uid for uid, u in users.items() if _is_ams_user(u)} | set(shops)
    products = [
        _normalize_product(p, users, shops)
        for p in products_raw
        if str(p.get("sellerId") or "") in ams_uids
    ]
    products.sort(key=lambda r: str(r.get("createdAt") or ""), reverse=True)
    return products, users, shops


def _product_kpis(products: list[dict]) -> dict:
    live = sum(1 for p in products if p["status"] in ("active", "live") and p["stockQty"] > 0)
    out_of_stock = sum(1 for p in products if p["stockQty"] <= 0)
    low_stock = sum(1 for p in products if p["stockState"] == "low_stock")
    prices = [float(p["price"]) for p in products if isinstance(p.get("price"), (int, float))]
    return {
        "total": len(products),
        "live": live,
        "outOfStock": out_of_stock,
        "lowStock": low_stock,
        "avgPrice": round(sum(prices) / len(prices), 2) if prices else None,
    }


@router.get("/personas/agri-market-seller/overview")
async def ams_overview(request: Request):
    """Persona KPI wall: emarket analytics + AMS-only product/order totals + recents."""
    client = get_http(request)
    headers = pass_through_headers(request)

    async def safe(coro):
        try:
            return {"data": await coro, "error": None}
        except Exception as exc:
            return {"data": None, "error": str(exc) or "fetch failed"}

    async def ams_product_summary():
        products, _, _ = await _ams_products(client, headers)
        return {"total": len(products), "data": products[:5]}

    analytics, products, orders = await asyncio.gather(
        safe(_get_json(client, "/v1/admin/analytics/emarket", headers)),
        safe(ams_product_summary()),
        safe(_get_json(client, "/v1/admin/marketplace/orders", headers, params={"page": 1, "pageSize": 5})),
    )

    em = analytics["data"] or {}
    return {
        "analytics": analytics,
        "products": {"total": (products["data"] or {}).get("total", 0), "recent": (products["data"] or {}).get("data") or [], "error": products["error"]},
        "orders": {"total": (orders["data"] or {}).get("total", 0), "recent": (orders["data"] or {}).get("data") or [], "error": orders["error"]},
        "kpis": {
            "sellers": em.get("totalSellers"),
            "gmv": em.get("gmv"),
            "totalOrders": em.get("totalOrders"),
            "aov": em.get("aov"),
            "returnRate": em.get("returnRate"),
            "monthlyGmv": em.get("monthlyGmv") or [],
            "ordersByStatus": em.get("ordersByStatus") or {},
            "topProducts": em.get("topProducts") or [],
            "topSellers": em.get("topSellers") or [],
        },
    }


@router.get("/personas/agri-market-seller/products")
async def ams_products(
    request: Request,
    status: str = "",
    category: str = "",
    search: str = "",
    page: int = Query(1, ge=1),
    pageSize: int = Query(20, ge=1, le=100),
):
    """AMS-only products (Android/web /v1/my-products + /v1/seller/products),
    normalized and joined with shop profile + seller identity, newest first."""
    client = get_http(request)
    headers = pass_through_headers(request)
    products, _, _ = await _ams_products(client, headers)
    kpis = _product_kpis(products)
    categories = sorted({str(p["category"]) for p in products if p.get("category")})

    filtered = products
    st = status.strip().lower()
    if st in ("live", "active"):
        filtered = [p for p in filtered if p["status"] in ("active", "live") and p["stockQty"] > 0]
    elif st == "out_of_stock":
        filtered = [p for p in filtered if p["stockQty"] <= 0]
    elif st == "low_stock":
        filtered = [p for p in filtered if p["stockState"] == "low_stock"]
    elif st in ("discontinued", "delisted"):
        filtered = [p for p in filtered if p["status"] in ("discontinued", "delisted")]
    elif st:
        filtered = [p for p in filtered if p["status"] == st]

    if category:
        filtered = [p for p in filtered if str(p.get("category") or "").lower() == category.lower()]
    if search:
        needle = search.strip().lower()
        keys = ("id", "name", "title", "brand", "category", "shopName", "sellerName", "sellerPhone", "batchNo")
        filtered = [p for p in filtered if any(needle in str(p.get(k) or "").lower() for k in keys)]

    total = len(filtered)
    start = (page - 1) * pageSize
    data = filtered[start:start + pageSize]
    return {
        "data": data,
        "rows": data,
        "total": total,
        "page": page,
        "pageSize": pageSize,
        "kpis": kpis,
        "categories": categories,
    }


@router.get("/marketplace/products")
async def marketplace_products(request: Request):
    params = {k: v for k, v in request.query_params.items() if k in PRODUCT_PARAMS}
    client = get_http(request)
    upstream = await client.get("/v1/admin/marketplace/products", params=params or None, headers=pass_through_headers(request))
    return Response(content=upstream.content, status_code=upstream.status_code, media_type=upstream.headers.get("content-type", "application/json"))


@router.get("/marketplace/orders")
async def marketplace_orders(request: Request):
    params = {k: v for k, v in request.query_params.items() if k in ORDER_PARAMS}
    client = get_http(request)
    upstream = await client.get("/v1/admin/marketplace/orders", params=params or None, headers=pass_through_headers(request))
    return Response(content=upstream.content, status_code=upstream.status_code, media_type=upstream.headers.get("content-type", "application/json"))


@router.get("/personas/agri-market-seller/shops")
async def ams_shops(request: Request):
    """Real seller shop profiles (seller_shop_profiles) with owner identity and
    moderation status, proxied from the upstream admin AMS endpoint."""
    client = get_http(request)
    headers = pass_through_headers(request)
    params = {}
    q = request.query_params.get("search")
    status = request.query_params.get("status")
    if status:
        params["status"] = status
    upstream = await client.get("/v1/admin/ams/shops", params=params, headers=headers)
    if upstream.status_code >= 400:
        return Response(content=upstream.content, status_code=upstream.status_code, media_type=upstream.headers.get("content-type", "application/json"))
    payload = upstream.json()
    rows = payload.get("data") or []
    if q:
        needle = q.lower()
        rows = [r for r in rows if needle in str(r.get("shopName", "")).lower() or needle in str(r.get("ownerName", "")).lower() or needle in str(r.get("ownerPhone", ""))]
    return {"data": rows, "total": len(rows)}


async def _proxy_ams_list(request: Request, upstream_path: str):
    """Shared proxy for the upstream admin AMS list endpoints."""
    client = get_http(request)
    headers = pass_through_headers(request)
    params = {k: v for k, v in request.query_params.items() if k in ("status",)}
    upstream = await client.get(upstream_path, params=params, headers=headers)
    if upstream.status_code >= 400:
        return Response(content=upstream.content, status_code=upstream.status_code, media_type=upstream.headers.get("content-type", "application/json"))
    payload = upstream.json()
    rows = payload.get("data") or []
    q = (request.query_params.get("search") or "").lower()
    if q:
        rows = [r for r in rows if any(q in str(v).lower() for v in r.values() if isinstance(v, str))]
    return {"data": rows, "total": len(rows)}


@router.get("/personas/agri-market-seller/enquiries")
async def ams_enquiries(request: Request):
    """All product enquiries across AMS shops (proxied from upstream admin)."""
    return await _proxy_ams_list(request, "/v1/admin/ams/enquiries")


@router.get("/personas/agri-market-seller/quotations")
async def ams_quotations(request: Request):
    """All quotations across AMS shops (proxied from upstream admin)."""
    return await _proxy_ams_list(request, "/v1/admin/ams/quotations")


@router.get("/personas/agri-market-seller/stock")
async def ams_stock(request: Request):
    """Stock movement ledger across AMS shops (proxied from upstream admin)."""
    return await _proxy_ams_list(request, "/v1/admin/ams/stock")


@router.get("/personas/agri-market-seller/offers")
async def ams_offers(request: Request):
    """Coupons/offers across AMS shops (proxied from upstream admin)."""
    return await _proxy_ams_list(request, "/v1/admin/ams/coupons")
