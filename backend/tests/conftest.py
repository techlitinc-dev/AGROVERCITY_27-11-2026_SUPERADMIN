import json
import os

os.environ.setdefault("SPA_REBUILD_WAIT", "0")  # no rebuild waits in tests

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app import credentials as credentials_module

ADMIN_USER = {
    "id": "admin-super",
    "name": "Super Admin Root",
    "phone": "+919000000001",
    "isAdmin": True,
    "adminRole": "superadmin",
    "status": "active",
}

CALLS = []  # (method, path, headers, body) — lets tests assert forwarding behaviour


def ok(payload):
    return httpx.Response(200, json=payload)


def mock_handler(request: httpx.Request) -> httpx.Response:
    body = json.loads(request.content.decode() or "{}")
    headers = dict(request.headers)
    CALLS.append((request.method, request.url.path, headers, body))

    auth = request.headers.get("authorization", "")
    path = request.url.path

    if path == "/v1/auth/login":
        phone, mpin = body.get("phone"), body.get("mpin")
        if phone == "+919000000001" and mpin == "1234":
            return ok({"accessToken": "at-1", "refreshToken": "rt-1", "isNewUser": False, "user": ADMIN_USER})
        if phone == "+919999000005":
            return httpx.Response(
                429,
                json={"error": {"code": "ACCOUNT_LOCKED", "message": "locked after 5 failed attempts", "retryAfterSeconds": 900, "fieldErrors": {}}},
            )
        return httpx.Response(404, json={"error": {"code": "USER_NOT_FOUND", "message": "no account found for this phone number", "fieldErrors": {}}})

    if path == "/v1/users/me":
        if auth == "Bearer at-1":
            return ok(ADMIN_USER)
        return httpx.Response(401, json={"error": {"code": "UNAUTHORIZED", "message": "missing or invalid token", "fieldErrors": {}}})

    if path == "/v1/auth/refresh":
        if body.get("refreshToken") == "rt-1":
            return ok({"accessToken": "at-2", "refreshToken": "rt-2", "tokenType": "bearer"})
        return httpx.Response(401, json={"error": {"code": "INVALID_REFRESH", "message": "bad refresh token", "fieldErrors": {}}})

    if path == "/v1/auth/logout":
        return ok({"ok": True})

    if path == "/v1/auth/sessions" and request.method == "GET":
        if auth == "Bearer at-1":
            return ok({"sessions": [
                {"jti": "s-1", "userAgent": "Chrome / Linux", "ip": "127.0.0.1", "createdAt": "2026-11-27T09:00:00", "lastActiveAt": "2026-11-27T10:00:00", "current": True},
                {"jti": "s-2", "userAgent": "Firefox / Windows", "ip": "203.0.113.7", "createdAt": "2026-11-26T08:00:00", "lastActiveAt": "2026-11-26T18:30:00", "current": False},
            ]})
        return httpx.Response(401, json={"error": {"code": "UNAUTHORIZED", "message": "missing or invalid token", "fieldErrors": {}}})

    if path.startswith("/v1/auth/sessions/") and request.method == "DELETE":
        return ok({"ok": True})

    if path == "/v1/admin/users":
        if auth != "Bearer at-1":
            return httpx.Response(401, json={"error": {"code": "UNAUTHORIZED", "message": "missing or invalid token", "fieldErrors": {}}})
        from datetime import datetime, timedelta, timezone
        today = datetime.now(timezone.utc).replace(hour=6, minute=0, second=0, microsecond=0)
        yesterday = today - timedelta(days=1)
        return ok({
            "data": [
                {"id": "u-1", "primaryProfile": "farmer", "createdAt": today.isoformat(), "agriCoins": 1250, "kycStatus": "verified"},
                {"id": "u-2", "primaryProfile": "broker", "createdAt": yesterday.isoformat(), "agriCoins": 40, "kycStatus": "pending"},
            ],
            "page": 1, "pageSize": 100, "total": 2, "totalPages": 1,
        })

    if path.startswith("/v1/admin/users/") and path.endswith("/content/summary"):
        uid = path.split("/")[4]
        return ok({"userId": uid, "lotsCount": 1, "ordersCount": 2, "tripsCount": 0, "reviewsCount": 1, "productsCount": 3, "uploadsCount": 2})

    if path.startswith("/v1/admin/users/") and path.endswith("/summary"):
        uid = path.split("/")[4]
        return ok({"id": uid, "full_name": "Ram Singh", "phone": "+919999999999", "status": "ACTIVE", "is_blocked": False, "kyc_status": "PENDING", "personas": [{"role": "FARMER", "is_active": True}]})

    if path.startswith("/v1/admin/users/") and path.endswith("/kyc"):
        return ok({"data": [{"docType": "AADHAAR", "status": "PENDING"}], "total": 1})

    if path.startswith("/v1/admin/users/") and path.endswith("/content/reviews"):
        return ok({"data": [], "total": 0})

    if path.startswith("/v1/admin/users/") and path.endswith("/status") and request.method == "POST":
        return ok({"ok": True, "blocked": body.get("is_blocked")})

    if path.startswith("/v1/admin/auth/users/") and path.endswith("/reset-mpin"):
        return ok({"tempMpin": "4821"})

    if path == "/api/v1/admin/users/stats":
        return ok({"total_users": 2, "kyc_backlog": 1, "blocked_accounts": 0, "new_users_in_range": 2})

    if path == "/v1/admin/kyc/queue":
        return ok({"data": [
            {"docId": "doc-1", "docType": "AADHAAR", "status": "PENDING", "submittedAt": "2026-11-26T08:00:00", "user": {"name": "Tushar", "phone": "+919975721517"}}
        ], "total": 1})

    if path.startswith("/v1/admin/kyc/") and request.method == "POST":
        return ok({"ok": True})

    if path == "/v1/admin/analytics/emarket":
        return ok({"gmv": 0, "totalOrders": 0, "totalSellers": 5, "aov": 0.0, "returnRate": 0.0, "monthlyGmv": [{"month": "2026-11", "amount": 0}], "ordersByStatus": {}, "topProducts": [], "topSellers": []})

    if path == "/v1/admin/marketplace/products":
        return ok({"data": [
            {"id": "p-1", "name": "Tomato", "category": "Vegetables", "price": 40, "stockQty": 10, "status": "live"},
            {"id": "p-2", "name": "Onion", "category": "Vegetables", "price": 30, "stockQty": 0, "status": "live"},
        ], "total": 2, "page": 1, "pageSize": 5})

    if path == "/v1/admin/marketplace/orders":
        return ok({"data": [], "total": 0, "page": 1, "pageSize": 5})

    if path == "/v1/admin/approvals":
        return ok({"data": [], "total": 0})

    if path == "/v1/admin/marketplace/categories" and request.method == "GET":
        return ok({"data": [
            {"id": "c-1", "name": "Vegetables", "active": True},
            {"id": "c-2", "name": "Fruits", "active": False},
        ], "total": 2})

    if path == "/v1/admin/marketplace/categories" and request.method == "POST":
        return ok({"ok": True})

    if path.startswith("/v1/admin/marketplace/products/") and request.method == "PUT":
        return ok({"ok": True})

    if path.startswith("/v1/admin/approvals/") and path.endswith("/reject"):
        return ok({"ok": True})

    if path.startswith("/v1/admin/courses/"):
        return ok({"ok": True})

    if path == "/v1/admin/content/news" and request.method == "POST":
        return ok({"ok": True})

    # --- Module 04.02: Agri Vyapari admin surface ---
    if path == "/v1/admin/vyapari/requirements" and request.method == "GET":
        return ok({"data": [
            {"id": "req-1", "crop": "Cotton", "quantity": 40, "maxPrice": 6000, "district": "Nagpur", "status": "open", "createdAt": "2026-11-29T06:00:00+00:00", "responses": 2},
            {"id": "req-2", "crop": "Wheat", "quantity": 100, "maxPrice": 2400, "district": "Indore", "status": "fulfilled", "createdAt": "2026-10-15T06:00:00+00:00", "responses": 5},
            {"id": "req-3", "crop": "Soybean", "quantity": 20, "maxPrice": 4200, "district": "Ujjain", "status": "rejected", "createdAt": "2026-11-20T06:00:00+00:00", "responses": 0},
        ], "total": 3})

    if path == "/v1/admin/vyapari/requirements" and request.method == "POST":
        return ok({"id": "req-new", "status": "open"})

    if path.startswith("/v1/admin/vyapari/requirements/"):
        return ok({"id": "req-1", "status": "open"})

    if path == "/v1/admin/vyapari/produce-searches" and request.method == "GET":
        return ok({"data": [
            {"id": "s-1", "searcherId": "u-broker", "searcherName": "Vijay Vyapari", "searcherPersona": "broker", "crop": "Cotton", "state": "MH", "minQty": 10, "resultCount": 4, "at": "2026-11-29T08:00:00+00:00"},
            {"id": "s-2", "searcherId": "u-broker", "searcherName": "Vijay Vyapari", "searcherPersona": "broker", "crop": "Maize", "state": "", "minQty": None, "resultCount": 0, "at": "2026-11-28T08:00:00+00:00"},
            {"id": "s-3", "searcherId": "u-2", "searcherName": "Other", "searcherPersona": "farmer", "crop": "Cotton", "state": "GJ", "minQty": 5, "resultCount": 2, "at": "2026-11-27T08:00:00+00:00"},
        ], "total": 3})

    if path == "/v1/admin/vyapari/produce-searches" and request.method == "POST":
        return ok({"id": "s-new"})

    if path.startswith("/v1/admin/vyapari/produce-searches/") and request.method == "DELETE":
        return httpx.Response(204)

    if path == "/v1/admin/vyapari/connections" and request.method == "GET":
        return ok({"data": [
            {"id": "f-1", "followerId": "u-broker", "followerName": "Vijay Vyapari", "followerPersona": "broker", "targetId": "u-farmer", "targetName": "Ram Farmer", "targetPersona": "farmer", "connectedAt": "2026-11-25T08:00:00+00:00"},
            {"id": "f-2", "followerId": "u-broker", "followerName": "Vijay Vyapari", "followerPersona": "broker", "targetId": "u-t", "targetName": "T Transport", "targetPersona": "transporter", "connectedAt": "2026-10-01T08:00:00+00:00"},
        ], "total": 2})

    if path == "/v1/admin/mandi/rates" and request.method == "GET":
        return ok({"data": [
            {"id": "r-1", "crop": "Cotton", "mandi": "Nagpur", "modalPrice": 6000, "minPrice": 5800, "maxPrice": 6200, "status": "approved", "date": "2026-11-28"},
            {"id": "r-2", "crop": "Cotton", "mandi": "Wardha", "modalPrice": 6600, "minPrice": 6400, "maxPrice": 6800, "status": "approved", "date": "2026-11-29"},
        ], "total": 2})

    if path.startswith("/v1/admin/vyapari/connections/"):
        return httpx.Response(204)

    # --- Module 04.03: Equipment Owner admin surface ---
    if path == "/v1/admin/equipment" and request.method == "GET":
        return ok({"data": [
            {"id": "eq-1", "name": "Swaraj Tractor", "type": "tractor", "ownerId": "u-1", "location": "Nagpur", "hourlyRate": 450, "docStatus": "verified", "active": True, "createdAt": "2026-11-20T06:00:00+00:00"},
            {"id": "eq-2", "name": "Thresher T-2", "type": "thresher", "ownerId": "u-2", "location": "Indore", "hourlyRate": 300, "docStatus": "pending", "active": True, "createdAt": "2026-11-28T06:00:00+00:00"},
        ], "total": 2})

    if path == "/v1/admin/equipment" and request.method == "POST":
        return ok({"success": True, "equipment": {"id": "eq-new"}})

    if path.startswith("/v1/admin/equipment/bookings"):
        if request.method == "GET":
            return ok({"data": [
                {"id": "bk-1", "entryType": "booking", "userId": "u-1", "equipmentId": "eq-1", "equipmentName": "Swaraj Tractor", "date": "2026-11-30", "slotName": "Morning", "rentRupees": 1800, "status": "pending", "createdAt": "2026-11-29T06:00:00+00:00"},
                {"id": "bk-2", "entryType": "booking", "userId": "u-2", "equipmentId": "eq-1", "equipmentName": "Swaraj Tractor", "date": "2026-11-25", "slotName": "Full day", "rentRupees": 3600, "status": "accepted", "createdAt": "2026-11-24T06:00:00+00:00"},
                {"id": "bk-3", "entryType": "booking", "userId": "u-1", "equipmentId": "eq-2", "equipmentName": "Thresher T-2", "date": "2026-11-20", "slotName": "Morning", "rentRupees": 900, "status": "completed", "createdAt": "2026-11-19T06:00:00+00:00", "startedAt": "2026-11-20T06:00:00+00:00", "completedAt": "2026-11-20T14:00:00+00:00"},
            ], "total": 3})
        return ok({"success": True, "booking": {"id": "bk-1"}})

    if path.startswith("/v1/admin/equipment/"):
        return ok({"success": True, "equipment": {"id": "eq-1"}})

    if path.startswith("/v1/admin/content/news/") and request.method == "DELETE":
        return ok({"ok": True})

    if path == "/v1/admin/kyc/pending":
        return ok({"data": [], "total": 0})

    if path == "/v1/admin/approvals":
        return ok({"data": []})

    if path in ("/v1/admin/orders", "/v1/admin/equipment/bookings", "/v1/admin/transport/bookings"):
        return ok({"data": [], "total": 0, "page": 1, "pageSize": 1})

    if path == "/v1/admin/verify-mpin":
        if auth != "Bearer at-1":
            return httpx.Response(401, json={"error": {"code": "UNAUTHORIZED", "message": "missing or invalid token", "fieldErrors": {}}})
        if body.get("mpin") == "1234":
            return ok({"ok": True})
        return httpx.Response(403, json={"error": {"code": "INVALID_MPIN", "message": "incorrect mpin", "fieldErrors": {}}})

    if path == "/v1/auth/mpin/set" and request.method == "POST":
        if auth != "Bearer at-1":
            return httpx.Response(401, json={"error": {"code": "UNAUTHORIZED", "message": "missing or invalid token", "fieldErrors": {}}})
        return ok({"ok": True})

    return httpx.Response(404, json={"error": {"code": "MOCK_NOT_FOUND", "message": path, "fieldErrors": {}}})


@pytest.fixture(autouse=True)
def isolate_credentials_store(tmp_path, monkeypatch):
    """Never let tests read runtime state from backend/app/data/."""
    monkeypatch.setattr(credentials_module, "ADMIN_CREDENTIALS_FILE", tmp_path / "admin_credentials.json")


@pytest.fixture()
def client():
    CALLS.clear()
    app = create_app()
    mock = httpx.AsyncClient(transport=httpx.MockTransport(mock_handler), base_url="http://upstream")
    with TestClient(app) as c:
        app.state.http = mock  # set after lifespan startup, which would overwrite it
        c.calls = CALLS  # same list object the mock handler appends to
        yield c
