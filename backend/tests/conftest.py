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

# Clock-relative dates so "today"-dependent fixtures stay valid as days roll over
# (the gateway computes its own _today() from the wall clock).
from datetime import datetime, timedelta, timezone  # noqa: E402

TODAY = datetime.now(timezone.utc).date().isoformat()
YESTERDAY = (datetime.now(timezone.utc).date() - timedelta(days=1)).isoformat()
THIS_MONTH = datetime.now(timezone.utc).strftime("%Y-%m")
NOW_ISO = datetime.now(timezone.utc).isoformat(timespec="seconds")
TWO_DAYS_AGO = (datetime.now(timezone.utc) - timedelta(days=2)).isoformat(timespec="seconds")
TEN_DAYS_AGO = (datetime.now(timezone.utc) - timedelta(days=10)).isoformat(timespec="seconds")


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

    if path == "/v1/admin/activity/feed" and request.method == "GET":
        if auth != "Bearer at-1":
            return httpx.Response(401, json={"error": {"code": "UNAUTHORIZED", "message": "missing or invalid token", "fieldErrors": {}}})
        return ok({
            "data": [
                {
                    "id": "produce_posted:lot_1",
                    "ts": NOW_ISO,
                    "persona": "farmer",
                    "personaLabel": "Farmer",
                    "kind": "produce_posted",
                    "actorId": "u-1",
                    "actorName": "Test Farmer",
                    "title": "Produce posted — Wheat (20 qtl)",
                    "detail": "Expected ₹2,400/qtl",
                    "status": "pending_review",
                    "link": "/ops/lots",
                    "needsAction": True,
                }
            ],
            "total": 1,
            "serverTime": NOW_ISO,
        })

    if path == "/v1/admin/ams/shops":
        rows = [
            {"id": "u-s1", "shopName": "Test Agri Shop", "ownerName": "Seller One", "ownerPhone": "+919111111111", "deliveryArea": "Pune", "pickupAddress": "Pune Yard", "status": "active", "createdAt": "2026-11-20T00:00:00"},
            {"id": "u-s2", "shopName": "Suspended Store", "ownerName": "Seller Two", "ownerPhone": "+919222222222", "deliveryArea": "Nashik", "pickupAddress": "Nashik Yard", "status": "suspended", "createdAt": "2026-11-21T00:00:00"},
        ]
        st = request.url.params.get("status")
        if st:
            rows = [r for r in rows if r["status"] == st]
        return ok({"data": rows, "total": len(rows)})

    if path == "/v1/admin/users" and request.method == "POST":
        if body.get("phone") == "+919000000000":
            return httpx.Response(409, json={"error": {"code": "DUPLICATE", "message": "phone already registered", "fieldErrors": {}}})
        return httpx.Response(201, json={
            "id": "u-new", "uid": "u-new", "name": body.get("name"), "phone": body.get("phone"),
            "primaryProfile": body.get("primary_role"), "linkedProfiles": body.get("roles"),
            "state": body.get("state"), "district": body.get("district"),
            "status": (body.get("status") or "").lower(), "kycStatus": body.get("kyc_status"),
        })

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

    if path.startswith("/v1/admin/users/") and path.endswith("/activities") and request.method == "GET":
        return ok({"activities": [
            {"id": "act-1", "timestamp": "2026-11-29T06:00:00+00:00", "eventType": "LOGIN_SUCCESS", "category": "auth", "resource": "auth_service", "ipAddress": "203.0.113.10", "payload": {"method": "mpin", "platform": "android"}},
            {"id": "act-2", "timestamp": "2026-11-28T06:00:00+00:00", "eventType": "ORDER_PLACED", "category": "marketplace", "resource": "orders", "ipAddress": "203.0.113.10", "payload": {"orderId": "mo-1"}},
        ], "total": 2, "page": 1, "limit": 20})

    if path.startswith("/v1/admin/users/") and path.endswith("/logins") and request.method == "GET":
        return ok({"logins": [
            {"id": "log-1", "timestamp": "2026-11-29T06:00:00+00:00", "ipAddress": "203.0.113.10", "userAgent": "Mozilla/5.0 (Linux; Android 14)", "geoLocation": "Pune, Maharashtra, IN", "device": "Android Smartphone", "authMethod": "MPIN", "status": "SUCCESS"},
            {"id": "log-2", "timestamp": "2026-11-20T06:00:00+00:00", "ipAddress": "198.51.100.7", "userAgent": "Mozilla/5.0 (Windows NT 10.0)", "geoLocation": "Mumbai, Maharashtra, IN", "device": "Windows PC", "authMethod": "OTP", "status": "FAILED"},
        ], "total": 2, "page": 1, "limit": 20})

    if path.startswith("/v1/admin/users/") and path.endswith("/sessions/revoke") and request.method == "POST":
        return ok({"success": True, "revoked": body.get("session_id", "all")})

    if path.startswith("/v1/admin/users/") and path.endswith("/sessions") and request.method == "GET":
        uid = path.split("/")[4]
        return ok({"userId": uid, "sessions": [
            {"sessionId": "sess-1", "device": "Android Smartphone", "ipAddress": "203.0.113.10", "lastActive": "2026-11-29T06:00:00+00:00", "isCurrent": True},
            {"sessionId": "sess-2", "device": "Windows PC", "ipAddress": "198.51.100.7", "lastActive": "2026-11-20T06:00:00+00:00", "isCurrent": False},
        ], "fcmTokens": ["fcm-1"]})

    if path.startswith("/v1/admin/users/") and path.endswith("/audit-trail") and request.method == "GET":
        return ok({"auditTrail": [
            {"id": "aud-1", "timestamp": "2026-11-27T06:00:00+00:00", "action": "kyc_override", "adminName": "Super Admin Root", "reason": "documents verified", "ipAddress": "65.20.92.22"},
        ], "total": 1, "page": 1, "limit": 20})

    if path.startswith("/v1/admin/users/") and path.endswith("/profile") and request.method == "PATCH":
        return ok({"ok": True, "updated": body})

    if path.startswith("/v1/admin/users/") and path.endswith("/kyc") and request.method == "PUT":
        if body.get("remarks") == "__timeout__":
            raise httpx.ReadTimeout("simulated upstream notify hang")
        return ok({"ok": True, "overridden": body})

    if path.startswith("/v1/admin/users/") and path.endswith("/kyc"):
        return ok({"kycStatus": "RESUBMISSION_REQUESTED", "data": [{"docType": "AADHAAR", "status": "PENDING"}], "total": 1})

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


    if path == "/v1/admin/ai/analysis-runs" and request.method == "GET":
        return ok({"data": [
            {"id": "ai-1", "module": "mandi", "at": "2026-11-29T06:00:00+00:00", "latencyMs": 1200, "confidence": 0.8, "model": "gemini-1.5", "fallbackUsed": False, "answers": {"recommendations": ["sell"]}},
            {"id": "ai-2", "module": "weather", "at": "2026-11-25T06:00:00+00:00", "latencyMs": 2400, "confidence": 0.3, "model": "gemini-1.5", "fallbackUsed": True, "answers": {"error": "quota"}},
            {"id": "ai-3", "module": "mandi", "at": "2026-10-01T06:00:00+00:00", "latencyMs": 800, "confidence": 0.7, "model": "gemini-1.0", "fallbackUsed": False, "answers": {}},
        ], "total": 3})

    if path.startswith("/v1/admin/ai/analysis-runs/") and request.method == "DELETE":
        return httpx.Response(204)

    if path.startswith("/v1/admin/content/news/") and request.method in ("PUT", "DELETE"):
        return ok({"success": True, "id": "n-1"})


    if path.startswith("/v1/admin/advisory/scans/") and request.method == "POST":
        return ok({"success": True, "scan": {"scanId": "s-1", "adminFlag": {"reason": "lab check"}}})

    if path == "/v1/admin/climate/lookups" and request.method == "GET":
        state_q = request.url.params.get("state", "").lower()
        district_q = request.url.params.get("district", "").lower()
        type_q = request.url.params.get("type", "")
        rows_out = [
            {"id": "wl-1", "at": "2026-11-29T06:00:00+00:00", "userId": "u-1", "userName": "Ram", "state": "Maharashtra", "district": "Nagpur", "dataType": "forecast", "source": "weather-api", "payload": "{\"tempC\": 31}"},
            {"id": "wl-2", "at": "2026-11-28T06:00:00+00:00", "userId": "u-2", "userName": "Shyam", "state": "Madhya Pradesh", "district": "Indore", "dataType": "alert", "source": "imd", "payload": "{\"alert\": true}"},
            {"id": "wl-3", "at": "2026-10-01T06:00:00+00:00", "userId": "u-1", "userName": "Ram", "state": "Maharashtra", "district": "Pune", "dataType": "forecast", "source": "weather-api", "payload": "{}"},
        ]
        if state_q:
            rows_out = [r for r in rows_out if state_q in r["state"].lower()]
        if district_q:
            rows_out = [r for r in rows_out if district_q in r["district"].lower()]
        if type_q:
            rows_out = [r for r in rows_out if r["dataType"] == type_q]
        return ok({"data": rows_out, "total": len(rows_out)})

    if path.startswith("/v1/admin/climate/lookups/") and request.method == "DELETE":
        return httpx.Response(204)


    if path == "/v1/admin/gamification/ledger" and request.method == "GET":
        return ok({"data": [
            {"id": "le-1", "userId": "u-1", "userName": "Ram Singh", "amount": 500, "reason": "task reward", "source": "tasks", "at": "2026-11-29T06:00:00+00:00"},
            {"id": "le-2", "userId": "u-1", "userName": "Ram Singh", "amount": -200, "reason": "redemption", "source": "marketplace", "at": "2026-11-28T06:00:00+00:00"},
            {"id": "le-3", "userId": "u-2", "userName": "Broker Vijay", "amount": 750, "reason": "correction", "source": "admin", "at": "2026-11-25T06:00:00+00:00"},
            {"id": "le-4", "userId": "u-1", "userName": "Ram Singh", "amount": 100, "reason": "old", "source": "tasks", "at": "2026-10-01T06:00:00+00:00"},
        ], "total": 4})

    if path == "/v1/admin/gamification/adjust" and request.method == "POST":
        return ok({"success": True, "uid": "u-1", "deltaCoins": -300})

    if path == "/v1/admin/gurukul/enrollments" and request.method == "GET":
        return ok({"data": [
            {"id": "enr-1", "userId": "u-1", "learnerName": "Ram Singh", "learnerPhone": "+919876543210", "learnerPersona": "farmer", "courseId": "gc-1", "progressPercent": 100.0, "isCompleted": True, "learningStatus": "completed", "completedAt": "2026-11-27T06:00:00+00:00", "certificateId": "CERT-GS-GC1-ABC123", "amountRupees": 499, "createdAt": "2026-11-20T06:00:00+00:00"},
            {"id": "enr-2", "userId": "u-2", "learnerName": "Broker Vijay", "courseId": "gc-2", "progressPercent": 40.0, "isCompleted": False, "learningStatus": "inProgress", "createdAt": "2026-11-26T06:00:00+00:00"},
            {"id": "enr-3", "userId": "u-1", "learnerName": "Ram Singh", "courseId": "gc-1", "progressPercent": 10.0, "isCompleted": False, "learningStatus": "notStarted", "createdAt": "2026-10-01T06:00:00+00:00"},
        ], "total": 3})

    if path == "/v1/admin/gurukul/certificates" and request.method == "GET":
        return ok({"data": [
            {"id": "u-1_gc-1", "enrollmentId": "enr-1", "userId": "u-1", "studentName": "Ram Singh", "courseId": "gc-1", "courseTitle": "Tomato Farming", "instructorId": "u-2", "instructorName": "Guru Ji", "certificateId": "CERT-GS-GC1-ABC123", "certificateStatus": "pending_admin", "certificateRequestedAt": "2026-11-27T06:00:00+00:00"},
            {"id": "u-1_gc-2", "enrollmentId": "u-1_gc-2", "userId": "u-1", "studentName": "Ram Singh", "courseId": "gc-2", "courseTitle": "Dairy Basics", "instructorId": "u-2", "instructorName": "Guru Ji", "certificateId": "CERT-GS-GC2-DEF456", "certificateStatus": "approved", "certificateIssuedAt": "2026-11-25T06:00:00+00:00"},
        ], "total": 2})

    if path.startswith("/v1/admin/gurukul/certificates/"):
        if path.endswith("/reject"):
            return ok({"id": "u-1_gc-1", "certificateStatus": "rejected"})
        if path.endswith("/generate"):
            return ok({"id": "u-1_gc-1", "certificateId": "CERT-GS-GC1-ABC123", "certificateStatus": "pending_admin", "certificateRequestedAt": "2026-11-28T06:00:00+00:00"})
        return ok({"id": "u-1_gc-1", "certificateStatus": "approved", "certificateIssuedAt": "2026-11-28T06:00:00+00:00"})

    if path.startswith("/v1/teachers/certificates/") and path.endswith("/download"):
        cert_id = path.split("/")[-2]
        if cert_id == "CERT-PENDING":
            return httpx.Response(403, json={"error": {"code": "CERTIFICATE_NOT_VERIFIED", "message": "certificate is awaiting admin verification", "fieldErrors": {}}})
        return ok({
            "certificateId": cert_id,
            "recipientName": "Ram Singh",
            "courseTitle": "Tomato Farming",
            "instructorName": "Guru Ji",
            "issuedAt": "2026-11-28T06:00:00+00:00",
            "institution": "GyanSetu Digital Krishi Gurukul",
            "platform": "Agrovercity",
            "certificateTitle": "Certificate of Completion in Tomato Farming",
            "fingerprintSha256": "f" * 64,
            "verificationUrl": f"https://agrovercity.com/verify/cert/{cert_id}",
            "qrPayload": json.dumps({"v": f"https://agrovercity.com/verify/cert/{cert_id}", "cert": cert_id, "sha256": "f" * 64}, separators=(",", ":")),
        })


    if path == "/v1/admin/schemes" and request.method == "GET":
        return ok({"data": [
            {"id": "sch-1", "name": "PM-KISAN", "category": "income", "level": "central", "states": ["All"], "benefitAmount": 6000, "status": "active"},
            {"id": "sch-2", "name": "Mukhyamantri Bagayat", "category": "horticulture", "level": "state", "states": ["Maharashtra"], "status": "active"},
        ], "total": 2})

    if path == "/v1/admin/schemes/applications" and request.method == "GET":
        return ok({"data": [
            {"id": "sch-1", "userId": "u-1", "userName": "Ram Singh", "schemeId": "sch-1", "schemeName": "PM-KISAN", "status": "submitted", "submittedAt": "2026-11-28T06:00:00+00:00"},
            {"id": "sch-1", "userId": "u-2", "userName": "Broker Vijay", "schemeId": "sch-1", "schemeName": "PM-KISAN", "status": "approved", "submittedAt": "2026-11-20T06:00:00+00:00"},
            {"id": "sch-2", "userId": "u-1", "userName": "Ram Singh", "schemeId": "sch-2", "schemeName": "Mukhyamantri Bagayat", "status": "underReview", "submittedAt": "2026-10-01T06:00:00+00:00"},
        ], "total": 3})

    if path.startswith("/v1/admin/schemes/applications/"):
        return ok({"success": True, "application": {"status": "approved"}})

    if path == "/v1/admin/referrals/attributions" and request.method == "GET":
        return ok({"data": [
            {"id": "ra-1", "referrerUid": "u-1", "referrerName": "Ram Singh", "referrerPersona": "farmer", "referredUid": "u-2", "referredName": "Broker Vijay", "referredPhone": "+91990000002", "code": "RAM123", "status": "credited", "credited": True, "fraudFlag": True, "createdAt": "2026-11-28T06:00:00+00:00"},
            {"id": "ra-2", "referrerUid": "u-2", "referrerName": "Broker Vijay", "referrerPersona": "broker", "referredUid": "u-3", "referredName": "New User", "referredPhone": "+91990000003", "code": "VIJ456", "status": "joined", "credited": False, "fraudFlag": False, "createdAt": "2026-11-25T06:00:00+00:00"},
            {"id": "ra-3", "referrerUid": "u-1", "referrerName": "Ram Singh", "referrerPersona": "farmer", "referredUid": "u-4", "referredName": "Old User", "referredPhone": "+91990000004", "code": "RAM123", "status": "credited", "credited": True, "fraudFlag": False, "createdAt": "2026-10-01T06:00:00+00:00"},
        ], "total": 3})

    if path.startswith("/v1/admin/referrals/attributions/"):
        if path.endswith("/flag"):
            return ok({"success": True, "attribution": {"fraudFlag": True}})
        return ok({"success": True, "attribution": {"status": "clawed_back"}, "clawedBackCoins": 100})


    if path == "/v1/admin/diary/entries" and request.method == "GET":
        has_photos = request.url.params.get("hasPhotos")
        all_rows = [
            {"id": "de-1", "userId": "u-1", "userName": "Ram Singh", "userPersona": "farmer", "title": "Sowed wheat", "category": "sowing", "type": "activity", "date": "2026-11-29", "notes": "10 acres", "photos": ["p1", "p2"], "createdAt": "2026-11-29T06:00:00+00:00", "updatedAt": "2026-11-29T08:00:00+00:00"},
            {"id": "de-2", "userId": "u-1", "userName": "Ram Singh", "userPersona": "farmer", "title": "Fertiliser expense", "category": "expense", "type": "expense", "date": "2026-11-25", "notes": "urea", "photos": [], "createdAt": "2026-11-25T06:00:00+00:00", "updatedAt": "2026-11-25T06:00:00+00:00"},
            {"id": "de-3", "userId": "u-2", "userName": "Broker Vijay", "userPersona": "broker", "title": "Old entry", "category": "note", "type": "activity", "date": "2026-10-01", "notes": "", "photos": ["p3"], "createdAt": "2026-10-01T06:00:00+00:00", "updatedAt": "2026-10-01T06:00:00+00:00"},
        ]
        if has_photos == "true":
            all_rows = [r for r in all_rows if r["photos"]]
        elif has_photos == "false":
            all_rows = [r for r in all_rows if not r["photos"]]
        return ok({"data": all_rows, "total": len(all_rows)})

    if path == "/v1/admin/land-records/documents" and request.method == "GET":
        status_q = request.url.params.get("status")
        all_rows = [
            {"id": "ld-1", "source": "listing", "userId": "u-1", "userName": "Ram Singh", "userPersona": "farmer", "docNo": "SN-42", "docName": "7/12 (listing attachment)", "village": "Rampur", "district": "Nagpur", "areaAcres": 4.0, "status": "pending", "verifier": "", "verifiedAt": "", "uploadedAt": "2026-11-28T06:00:00+00:00", "images": ["img1"]},
            {"id": "ld-2", "source": "kyc", "userId": "u-2", "userName": "Broker Vijay", "userPersona": "broker", "docNo": "ISS-9", "docName": "Record of Rights", "village": "", "district": "Indore", "areaAcres": None, "status": "verified", "verifier": "admin-super", "verifiedAt": "2026-11-29T06:00:00+00:00", "uploadedAt": "2026-11-27T06:00:00+00:00", "images": []},
            {"id": "ld-3", "source": "listing", "userId": "u-2", "userName": "Broker Vijay", "userPersona": "broker", "docNo": "SN-7", "docName": "7/12 (listing attachment)", "village": "Sonpur", "district": "Indore", "areaAcres": 10.0, "status": "rejected", "verifier": "admin-super", "verifiedAt": "2026-11-20T06:00:00+00:00", "uploadedAt": "2026-10-01T06:00:00+00:00", "images": ["img2"]},
        ]
        if status_q:
            all_rows = [r for r in all_rows if r["status"] == status_q]
        return ok({"data": all_rows, "total": len(all_rows)})

    if path.startswith("/v1/admin/land-records/documents/"):
        return ok({"success": True, "review": {"status": "verified"}})


    if path == "/v1/admin/ratings" and request.method == "GET":
        stars_q = request.url.params.get("stars")
        all_rows = [
            {"id": "rt-1", "raterId": "u-1", "raterName": "Ram Singh", "raterPersona": "farmer", "providerId": "u-2", "providerName": "Broker Vijay", "providerPersona": "broker", "bookingKind": "order", "stars": 1, "comment": "terrible service", "flagged": True, "status": "active", "createdAt": "2026-11-29T06:00:00+00:00"},
            {"id": "rt-2", "raterId": "u-2", "raterName": "Broker Vijay", "raterPersona": "broker", "providerId": "u-1", "providerName": "Ram Singh", "providerPersona": "farmer", "bookingKind": "course", "stars": 5, "comment": "great", "flagged": False, "status": "active", "createdAt": "2026-11-25T06:00:00+00:00"},
            {"id": "rt-3", "raterId": "u-1", "raterName": "Ram Singh", "raterPersona": "farmer", "providerId": "u-2", "providerName": "Broker Vijay", "providerPersona": "broker", "bookingKind": "booking", "stars": 1, "comment": "old removed", "flagged": False, "status": "removed", "createdAt": "2026-10-01T06:00:00+00:00"},
        ]
        if stars_q:
            all_rows = [r for r in all_rows if str(r["stars"]) == stars_q]
        return ok({"data": all_rows, "total": len(all_rows)})

    if path.startswith("/v1/admin/ratings/"):
        if path.endswith("/restore"):
            return ok({"success": True, "rating": {"status": "active"}})
        if path.endswith("/clear-flag"):
            return ok({"success": True, "rating": {"flagged": False}})
        return httpx.Response(204)  # DELETE remove


    if path == "/v1/admin/saved/items" and request.method == "GET":
        type_q = request.url.params.get("item_type")
        all_rows = [
            {"id": "sv-1", "userId": "u-1", "userName": "Ram Singh", "userPersona": "farmer", "itemType": "product", "itemRef": "pr-9", "itemName": "Drip Kit", "itemDetail": "₹2400", "collection": "wishlist", "savedAt": "2026-11-29T06:00:00+00:00"},
            {"id": "sv-2", "userId": "u-2", "userName": "Broker Vijay", "userPersona": "broker", "itemType": "course", "itemRef": "gc-1", "itemName": "Organic Farming 101", "itemDetail": "farming", "collection": "saved courses", "savedAt": "2026-11-27T06:00:00+00:00"},
            {"id": "sv-3", "userId": "u-1", "userName": "Ram Singh", "userPersona": "farmer", "itemType": "product", "itemRef": "pr-4", "itemName": "Sprayer", "itemDetail": "₹1800", "collection": "wishlist", "savedAt": "2026-10-01T06:00:00+00:00"},
        ]
        if type_q:
            all_rows = [r for r in all_rows if r["itemType"] == type_q]
        return ok({"data": all_rows, "total": len(all_rows)})

    if path == "/v1/admin/tree/plantations" and request.method == "GET":
        status_q = request.url.params.get("status")
        geo_q = request.url.params.get("geotagged")
        all_rows = [
            {"id": "tp-1", "farmerId": "u-1", "farmerName": "Ram Singh", "userPersona": "farmer", "treeSpecies": "Neem", "treeCount": 25, "plantingDate": "2026-11-20", "district": "Nagpur", "parcelName": "North parcel", "latitude": 21.1, "longitude": 79.1, "photoUrl": "p1.jpg", "survivalRate": 0.9, "survivalVerification": {"status": "verified", "remark": "field check", "by": "admin", "at": "2026-11-29T06:00:00+00:00"}, "createdAt": "2026-11-20T06:00:00+00:00"},
            {"id": "tp-2", "farmerId": "u-2", "farmerName": "Broker Vijay", "userPersona": "broker", "treeSpecies": "Banyan", "treeCount": 5, "plantingDate": "2026-11-25", "district": "Indore", "parcelName": "Farm edge", "latitude": None, "longitude": None, "photoUrl": "", "survivalRate": None, "createdAt": "2026-11-25T06:00:00+00:00"},
            {"id": "tp-3", "farmerId": "u-1", "farmerName": "Ram Singh", "userPersona": "farmer", "treeSpecies": "Neem", "treeCount": 40, "plantingDate": "2026-10-01", "district": "Nagpur", "parcelName": "Old parcel", "latitude": 21.2, "longitude": 79.2, "photoUrl": "p3.jpg", "survivalRate": 0.6, "survivalVerification": {"status": "failed", "remark": "drought", "by": "admin", "at": "2026-11-02T06:00:00+00:00"}, "createdAt": "2026-10-01T06:00:00+00:00"},
        ]
        if status_q:
            all_rows = [r for r in all_rows if (r.get("survivalVerification") or {}).get("status", "pending") == status_q]
        if geo_q == "true":
            all_rows = [r for r in all_rows if r.get("latitude") is not None]
        return ok({"data": all_rows, "total": len(all_rows)})

    if path.startswith("/v1/admin/tree/plantations/"):
        return ok({"success": True, "plantation": {"id": "tp-1"}})


    if path == "/v1/admin/audit" and request.method == "GET":
        return ok({"data": [
            {"id": "aud-1", "module": "equipment", "action": "equipment.suspend", "targetId": "eq-1",
             "reason": "fake documents", "adminId": "admin-super", "adminEmail": "superadmin@agrovercity.in",
             "ipAddress": "5.6.7.8", "at": TWO_DAYS_AGO,
             "previousState": {"docStatus": "verified"}, "newState": {"docStatus": "suspended"}},
            {"id": "aud-2", "module": "gamification", "action": "coin-adjust", "targetId": "u-1",
             "reason": "correction", "adminId": "admin-super", "adminEmail": "superadmin@agrovercity.in",
             "ipAddress": "5.6.7.8", "createdAt": TEN_DAYS_AGO},
        ]})

    if path == "/v1/admin/content/news" and request.method == "GET":
        return ok({"data": [
            {"id": "n-1", "title": "PM Scheme Update", "category": "schemes", "audioText": "audio version", "source": "PIB", "status": "published", "timestamp": "2026-11-28T06:00:00+00:00"},
            {"id": "n-2", "title": "Mandi Rates Today", "category": "mandi", "source": "Agrovercity", "status": "published", "timestamp": "2026-11-20T06:00:00+00:00"},
            {"id": "n-3", "title": "Old News", "category": "archive", "status": "unpublished", "timestamp": "2026-10-01T06:00:00+00:00"},
        ], "total": 3})

    if path == "/v1/admin/analytics/emarket":
        return ok({"gmv": 125000, "totalOrders": 42, "totalSellers": 7, "aov": 2976.0, "returnRate": 2.4, "monthlyGmv": [{"month": "2026-11", "amount": 125000}], "ordersByStatus": {"delivered": 40}, "topProducts": [], "topSellers": []})

    if path == "/v1/admin/marketplace/products":
        return ok({"data": [
            # Android POST /v1/my-products shape: title/mrp/discountedPrice/stock, no status.
            {"id": "p-1", "title": "Organic Vermicompost 5kg", "category": "Organic Inputs", "unit": "bag", "mrp": 500, "discountedPrice": 450, "stock": 20, "lowStockThreshold": 5, "sellerId": "u-s1", "sellerName": "Seller One", "createdAt": "2026-12-10T08:00:00+00:00"},
            {"id": "p-2", "title": "Neem Oil 1L", "category": "Organic Inputs", "unit": "litre", "mrp": 300, "discountedPrice": 300, "stock": 0, "sellerId": "u-s2", "sellerName": "Seller Two", "createdAt": "2026-12-09T08:00:00+00:00"},
            {"id": "p-3", "title": "Tomato Seeds", "category": "Seeds", "unit": "pack", "mrp": 100, "discountedPrice": 90, "stock": 3, "lowStockThreshold": 5, "sellerId": "u-s1", "sellerName": "Seller One", "createdAt": "2026-12-08T08:00:00+00:00"},
            # Agri Vyapari product — must never leak into AMS views.
            {"id": "p-4", "title": "DAP Fertiliser 50kg", "category": "Fertilisers", "unit": "bag", "mrp": 1350, "discountedPrice": 1300, "stock": 100, "sellerId": "u-2", "sellerName": "Broker Vijay", "createdAt": "2026-12-11T08:00:00+00:00"},
        ], "total": 4, "page": 1, "pageSize": 100})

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

    if path.startswith("/v1/admin/equipment/demand-posts"):
        return ok({"data": [
            {"id": "eqd-1", "userId": "u-1", "userName": "Ram Singh", "machineType": "Tractor", "village": "Satpur", "acres": 2.0, "dateFrom": "2026-12-16", "dateTo": "2026-12-18", "budgetPerHourRupees": 1000, "notes": "fast", "status": "open", "createdAt": f"{TODAY}T07:41:00+00:00", "quotes": [{"id": "eqq-1", "ownerId": "u-2", "ownerName": "Vijay Owner", "rateRupees": 950, "availableFrom": "2026-12-16", "availableTo": "2026-12-20", "status": "open"}]},
        ], "total": 1})

    if path.startswith("/v1/admin/equipment/"):
        return ok({"success": True, "equipment": {"id": "eq-1"}})

    # --- Modules 04.04/04.05: land + crop cycles admin surface ---
    if path == "/v1/admin/crop-cycles" and request.method == "GET":
        planner = request.url.params.get("planner")
        all_rows = [
            {"id": "cc-1", "userId": "u-1", "crop": "Wheat", "season": "rabi", "areaAcres": 2.0, "stage": "growing", "fromPlanner": True, "createdAt": "2026-11-29T06:00:00+00:00", "planDetails": {"steps": [1, 2, 3, 4, 5]}, "npk": {"source": "calculated", "soilType": "black", "n": 40, "p": 20, "k": 10, "ureaKgPerAcre": 69.6, "dapKgPerAcre": 34.8, "mopKgPerAcre": 20.0, "calculatedAt": "2026-11-29T07:00:00+00:00"}},
            {"id": "cc-2", "userId": "u-1", "crop": "Cotton", "season": "kharif", "areaAcres": 1.5, "stage": "growing", "fromPlanner": True, "createdAt": "2026-11-25T06:00:00+00:00", "planDetails": {"steps": [1, 2, 3]}},
            {"id": "cc-3", "userId": "u-1", "crop": "Soybean", "season": "kharif", "areaAcres": 2.5, "stage": "growing", "fromPlanner": False, "createdAt": "2026-11-20T06:00:00+00:00"},
            {"id": "cc-4", "userId": "u-2", "crop": "Maize", "season": "kharif", "areaAcres": 5.0, "stage": "harvested", "fromPlanner": False, "createdAt": "2026-10-01T06:00:00+00:00"},
            {"id": "cc-5", "userId": "u-1", "crop": "Bajra", "season": "Rabi", "areaAcres": 1.0, "stage": "growing", "status": "deleted", "isDeleted": True, "deletedAt": "2026-11-30T06:00:00+00:00", "deletedBy": "u-1", "deletedByRole": "farmer", "fromPlanner": False, "createdAt": "2026-11-28T06:00:00+00:00"},
        ]
        deleted = request.url.params.get("deleted")
        if deleted == "true":
            all_rows = [r for r in all_rows if r.get("isDeleted")]
        elif deleted == "false":
            all_rows = [r for r in all_rows if not r.get("isDeleted")]
        if planner == "true":
            all_rows = [r for r in all_rows if r["fromPlanner"]]
        elif planner == "false":
            all_rows = [r for r in all_rows if not r["fromPlanner"]]
        stage = request.url.params.get("stage")
        if stage:
            all_rows = [r for r in all_rows if stage in str(r.get("stage", "")).lower()]
        return ok({"data": all_rows, "total": len(all_rows)})

    if path == "/v1/admin/crop-cycles" and request.method == "POST":
        return ok({"id": "cc-new"})

    if path.startswith("/v1/admin/crop-cycles/"):
        return ok({"id": "cc-1"})

    if path == "/v1/admin/land/listings" and request.method == "GET":
        return ok({"data": [
            {"id": "ll-1", "village": "Rampur", "district": "Nagpur", "areaAcres": 4.0, "expectedRentRupees": 20000, "tenureMonths": 12, "status": "open", "createdAt": "2026-11-28T06:00:00+00:00"},
            {"id": "ll-2", "village": "Sonpur", "district": "Indore", "areaAcres": 10.0, "expectedRentRupees": 60000, "tenureMonths": 24, "status": "leased", "createdAt": "2026-10-15T06:00:00+00:00"},
            {"id": "ll-3", "village": "Tarmapur", "district": "Ujjain", "areaAcres": 3.0, "expectedRentRupees": 15000, "tenureMonths": 6, "status": "expired", "createdAt": "2026-09-01T06:00:00+00:00"},
        ], "total": 3})

    if path == "/v1/admin/land/listings" and request.method == "POST":
        return ok({"id": "ll-new"})

    if path.startswith("/v1/admin/land/listings/"):
        return ok({"id": "ll-1", "status": "open"})

    if path == "/v1/admin/land/lease-requests" and request.method == "GET":
        return ok({"data": [
            {"id": "lr-1", "farmerName": "Ram Singh", "durationMonths": 12, "offeredRentRupees": 18000, "intendedCrop": "Wheat", "status": "pending", "createdAt": "2026-11-29T06:00:00+00:00"},
            {"id": "lr-2", "farmerName": "Shyam Kumar", "durationMonths": 24, "offeredRentRupees": 55000, "intendedCrop": "Cotton", "status": "accepted", "createdAt": "2026-11-20T06:00:00+00:00"},
            {"id": "lr-3", "farmerName": "Amit Patel", "durationMonths": 6, "offeredRentRupees": 14000, "intendedCrop": "Maize", "status": "declined", "createdAt": "2026-10-01T06:00:00+00:00"},
        ], "total": 3})

    if path.startswith("/v1/admin/land/lease-requests/"):
        return ok({"id": "lr-1", "status": "accepted"})

    if path == "/v1/admin/land/leases" and request.method == "GET":
        return ok({"data": [
            {"id": "ls-1", "landlordId": "u-2", "tenantId": "u-1", "areaAcres": 4.0, "rentRupees": 30000, "status": "active", "createdAt": "2026-11-01T06:00:00+00:00"},
        ], "total": 1})

    if path == "/v1/admin/advisory/scans" and request.method == "GET":
        return ok({"data": [
            {"scanId": "s-1", "farmerId": "u-1", "plotId": "p-1", "photoUrl": "https://img/s1", "diagnosis": {"label": "Leaf Blight"}, "confidence": 0.82, "lowConfidence": False, "adminFlag": {"reason": "lab check", "by": "admin"}, "createdAt": "2026-11-29T06:00:00+00:00"},
            {"scanId": "s-2", "farmerId": "u-2", "plotId": "p-2", "photoUrl": "", "diagnosis": {"label": "Rust"}, "confidence": 0.4, "lowConfidence": True, "createdAt": "2026-10-01T06:00:00+00:00"},
        ], "total": 2, "metrics": {"totalScans": 2, "lowConfidenceRatePercent": 50.0}})

    if path == "/v1/admin/lots" and request.method == "GET":
        rows = [
            {"id": "lot-1", "crop": "Tomato", "farmerId": "u-1", "variety": "Bhagwa", "grade": "A", "quantityQuintals": 10, "quantityQuintal": 10, "expectedRate": 1500, "expectedPricePerQuintal": 1500, "harvestDate": "2026-11-27", "village": "Niphad", "location": "Niphad Phata", "photos": ["https://example.com/p1.jpg"], "status": "open", "createdAt": "2026-11-28T06:00:00+00:00"},
            {"id": "lot-2", "crop": "Onion", "farmerId": "u-1", "quantityQuintals": 25, "expectedRate": 2200, "status": "sold", "createdAt": "2026-11-20T06:00:00+00:00", "updatedAt": "2026-11-25T06:00:00+00:00"},
        ]
        status = request.url.params.get("status")
        if status:
            rows = [r for r in rows if r["status"] == status]
        return ok({"data": rows, "total": len(rows)})

    if path == "/v1/admin/chat/rooms" and request.method == "GET":
        only_farmers = request.url.params.get("onlyFarmers") == "true"
        rows = [
            {
                "id": "dm_u-vyapari-1_u-1", "kind": "direct", "crop": "potato", "hasFarmer": True,
                "farmerParty": {"id": "u-1", "name": "Ram Singh", "phone": "+919999999999", "persona": "farmer"},
                "otherParty": {"id": "u-vyapari-1", "name": "Vijay Vyapari", "phone": "+919900011122", "persona": "broker"},
                "counterpartyPersona": "broker", "lastMessageAt": "2026-12-15T08:01:00+00:00",
                "lastMessageText": "Yes, grade A.", "sealed": False, "createdAt": "2026-12-15T08:00:00+00:00", "messageCount": 2,
            },
            {
                "id": "dm_u-trans-1_u-vyapari-1", "kind": "direct", "crop": "", "hasFarmer": False,
                "farmerParty": {"id": "u-vyapari-1", "name": "Vijay Vyapari", "phone": "+919900011122", "persona": "broker"},
                "otherParty": {"id": "u-trans-1", "name": "Transporter One", "phone": "+919900033344", "persona": "transport"},
                "counterpartyPersona": "transport", "lastMessageAt": None,
                "lastMessageText": "", "sealed": True, "createdAt": "2026-12-15T07:00:00+00:00", "messageCount": 0,
            },
        ]
        if only_farmers:
            rows = [r for r in rows if r["hasFarmer"]]
        return ok({"data": rows, "total": len(rows), "page": 1, "pageSize": 20, "personaOptions": ["broker"]})

    if path.startswith("/v1/admin/chat/rooms/") and path.endswith("/messages") and request.method == "GET":
        return ok({
            "room": {
                "id": "dm_u-vyapari-1_u-1", "kind": "direct", "crop": "potato", "hasFarmer": True,
                "farmerParty": {"id": "u-1", "name": "Ram Singh", "phone": "+919999999999", "persona": "farmer"},
                "otherParty": {"id": "u-vyapari-1", "name": "Vijay Vyapari", "phone": "+919900011122", "persona": "broker"},
                "counterpartyPersona": "broker", "sealed": False, "createdAt": "2026-12-15T08:00:00+00:00",
            },
            "data": [
                {"id": "msg-1", "fromId": "u-1", "fromName": "Ram", "text": "Is 20q available?", "createdAt": "2026-12-15T08:00:30+00:00", "sender": {"id": "u-1", "name": "Ram Singh", "phone": "+919999999999", "persona": "farmer"}},
                {"id": "msg-2", "fromId": "u-vyapari-1", "fromName": "Vijay", "text": "Yes, grade A.", "createdAt": "2026-12-15T08:01:00+00:00", "sender": {"id": "u-vyapari-1", "name": "Vijay Vyapari", "phone": "+919900011122", "persona": "broker"}},
            ],
            "total": 2, "page": 1, "pageSize": 100,
        })

    if path.startswith("/v1/admin/chat/rooms/") and path.endswith("/seal") and request.method == "POST":
        sealed = bool(body.get("sealed", True))
        return ok({"id": "dm_u-vyapari-1_u-1", "kind": "direct", "sealed": sealed, "sealReason": "dispute review"})

    if path.startswith("/v1/admin/chat/users/") and path.endswith("/mute") and request.method == "POST":
        return ok({"userId": path.split("/")[5], "chatMutedUntil": "2026-12-16T08:00:00+00:00", "hours": body.get("hours", 24)})

    if path.startswith("/v1/admin/chat/users/") and path.endswith("/unmute") and request.method == "POST":
        return ok({"userId": path.split("/")[5], "chatMutedUntil": None})

    if path == "/v1/admin/transport/bookings" and request.method == "GET":
        return ok({"data": [
            {"id": "tb-1", "userId": "u-1", "transporterId": "u-2", "pickup": "Nagpur", "drop": "Pune", "commodity": "Tomato", "fare": 4500, "status": "delivered", "createdAt": f"{TODAY}T05:00:00+00:00", "updatedAt": f"{TODAY}T08:00:00+00:00", "startedAt": f"{TODAY}T06:00:00+00:00", "deliveredAt": f"{TODAY}T14:00:00+00:00", "podPhotos": ["p1"]},
            {"id": "tb-2", "userId": "u-1", "transporterId": "u-2", "pickup": "Nagpur", "drop": "Indore", "commodity": "Wheat", "fare": 5200, "status": "requested", "createdAt": f"{TODAY}T09:00:00+00:00"},
        ], "total": 2})

    if "/ai-scanner/scans/" in path and request.method == "PUT":
        return ok({"success": True, "reviewed": True})

    # --- Modules 04.06/04.07: gurukul + milk vendor admin surfaces ---
    if path == "/v1/admin/gurukul/courses" and request.method == "GET":
        return ok({"data": [
            {"id": "gc-1", "title": "Organic Farming 101", "instructorId": "u-2", "category": "farming", "priceRupees": 499, "enrollments": 120, "status": "published", "createdAt": "2026-11-28T06:00:00+00:00"},
            {"id": "gc-2", "title": "Soil Health Masterclass", "instructorId": "u-2", "category": "science", "priceRupees": 999, "enrollments": 0, "status": "pending", "createdAt": "2026-11-20T06:00:00+00:00"},
            {"id": "gc-3", "title": "Draft Course", "instructorId": "u-2", "category": "draft", "priceRupees": 0, "enrollments": 0, "status": "draft", "createdAt": "2026-10-01T06:00:00+00:00"},
        ], "total": 3})

    if path == "/v1/admin/gurukul/courses" and request.method == "POST":
        return ok({"id": "gc-new"})

    if path.startswith("/v1/admin/gurukul/courses/"):
        return ok({"id": "gc-1", "status": "suspended"})

    if path == "/v1/admin/gurukul/batches" and request.method == "GET":
        return ok({"data": [
            {"id": "b-1", "name": "Batch A", "courseId": "gc-1", "instructorId": "u-2", "studentsCount": 45, "startDate": "2026-11-01", "status": "active", "createdAt": "2026-11-01T06:00:00+00:00"},
            {"id": "b-2", "name": "Batch B", "courseId": "gc-2", "instructorId": "u-2", "studentsCount": 12, "startDate": "2026-12-01", "status": "upcoming", "createdAt": "2026-11-15T06:00:00+00:00"},
        ], "total": 2})

    if path.startswith("/v1/admin/gurukul/batches/"):
        return ok({"id": "b-1"})

    if path == "/v1/admin/gurukul/questions" and request.method == "GET":
        answered = request.url.params.get("answered")
        all_rows = [
            {"id": "q-1", "courseId": "gc-1", "studentId": "u-1", "questionText": "Which fertiliser?", "answered": True, "answer": "Use compost.", "askedAt": "2026-11-28T06:00:00+00:00", "answeredAt": "2026-11-28T18:00:00+00:00", "createdAt": "2026-11-28T06:00:00+00:00"},
            {"id": "q-2", "courseId": "gc-1", "studentId": "u-1", "questionText": "Sowing spacing?", "answered": False, "askedAt": "2026-11-29T06:00:00+00:00", "createdAt": "2026-11-29T06:00:00+00:00"},
        ]
        if answered == "true":
            all_rows = [r for r in all_rows if r["answered"]]
        elif answered == "false":
            all_rows = [r for r in all_rows if not r["answered"]]
        return ok({"data": all_rows, "total": len(all_rows)})

    if path.startswith("/v1/admin/gurukul/questions/"):
        return ok({"id": "q-1", "answered": True})

    if path == "/v1/admin/gurukul/studio" and request.method == "GET":
        return ok({"data": [
            {"id": "v-1", "itemType": "video", "title": "Drip Irrigation Setup", "instructor": "u-2", "category": "irrigation", "views": 340, "rating": 4.6, "publishedAt": "2026-11-25T06:00:00+00:00"},
            {"id": "a-1", "itemType": "article", "title": "Soil pH Guide", "author": "u-2", "category": "science", "views": 120, "publishedAt": "2026-10-01T06:00:00+00:00"},
        ], "total": 2})

    if path == "/v1/admin/milk-vendor/clients" and request.method == "GET":
        return ok({"data": [
            {"id": "mc-1", "name": "Suresh", "phone": "+919812340001", "vendorId": "u-2", "dailyQtyLitres": 2, "ratePaisaPerLitre": 6200, "status": "active", "createdAt": "2026-11-28T06:00:00+00:00"},
            {"id": "mc-2", "name": "Mahesh", "phone": "+919812340002", "vendorId": "u-2", "dailyQtyLitres": 1, "ratePaisaPerLitre": 6000, "status": "paused", "createdAt": "2026-11-20T06:00:00+00:00"},
            {"id": "mc-3", "name": "Dinesh", "phone": "+919812340003", "vendorId": "u-2", "dailyQtyLitres": 3, "ratePaisaPerLitre": 6400, "status": "deactivated", "createdAt": "2026-10-01T06:00:00+00:00"},
        ], "total": 3})

    if path == "/v1/admin/milk-vendor/clients" and request.method == "POST":
        return ok({"id": "mc-new"})

    if path.startswith("/v1/admin/milk-vendor/clients/"):
        return ok({"id": "mc-1", "status": "active"})

    if path == "/v1/admin/milk-vendor/rates" and request.method == "GET":
        return ok({"data": [
            {"id": "r-1", "vendorId": "u-2", "milkType": "buffalo", "fatPercent": 6.6, "snfPercent": 9.0, "ratePaisaPerLitre": 6400, "effectiveFrom": "2026-11-01", "updatedAt": "2026-11-25T06:00:00+00:00"},
            {"id": "r-2", "vendorId": "u-2", "milkType": "cow", "fatPercent": 4.2, "snfPercent": 8.5, "ratePaisaPerLitre": 5200, "effectiveFrom": "2026-10-01"},
        ], "total": 2})

    if path.startswith("/v1/admin/milk-vendor/rates"):
        if path == "/v1/admin/milk-vendor/rates" and request.method == "POST":
            return ok({"id": "r-new"})
        return ok({"id": "r-1"})

    if path == "/v1/admin/milk-vendor/bills" and request.method == "GET":
        return ok({"data": [
            {"id": "mb-1", "billNumber": "MV-1", "clientId": "mc-1", "grossTotalPaisa": 384000, "balancePaisa": 0, "status": "paid", "createdAt": f"{THIS_MONTH}-05T06:00:00+00:00"},
            {"id": "mb-2", "billNumber": "MV-2", "clientId": "mc-1", "grossTotalPaisa": 372000, "balancePaisa": 372000, "status": "shared", "createdAt": f"{THIS_MONTH}-25T06:00:00+00:00"},
        ], "total": 2})

    if path.startswith("/v1/admin/milk-vendor/bills/"):
        return ok({"id": "mb-2", "status": "cancelled"})

    if path == "/v1/admin/milk-vendor/payments" and request.method == "GET":
        return ok({"data": [
            {"id": "mp-1", "clientId": "mc-1", "amountPaisa": 200000, "type": "advance", "status": "ok", "createdAt": "2026-11-28T06:00:00+00:00"},
            {"id": "mp-2", "clientId": "mc-2", "amountPaisa": 384000, "type": "payment", "status": "ok", "createdAt": "2026-11-10T06:00:00+00:00"},
        ], "total": 2})

    if path.startswith("/v1/admin/milk-vendor/payments/"):
        return ok({"id": "mp-1", "status": "void"})

    if path == "/v1/admin/milk-vendor/deliveries" and request.method == "GET":
        date_q = request.url.params.get("date")
        all_rows = [
            {"id": "md-1", "vendorId": "u-2", "clientId": "mc-1", "deliveryDate": TODAY, "shift": "morning", "quantityMilliLitres": 2000, "fatPercent": 6.5, "snfPercent": 9.0, "status": "delivered", "createdAt": f"{TODAY}T03:00:00+00:00"},
            {"id": "md-2", "vendorId": "u-2", "clientId": "mc-2", "deliveryDate": TODAY, "shift": "evening", "quantityMilliLitres": 0, "status": "skipped", "createdAt": f"{TODAY}T10:00:00+00:00"},
            {"id": "md-3", "vendorId": "u-2", "clientId": "mc-1", "deliveryDate": YESTERDAY, "shift": "morning", "quantityMilliLitres": 2000, "fatPercent": 6.4, "snfPercent": 8.9, "status": "delivered", "corrections": [{"by": "admin"}], "createdAt": f"{YESTERDAY}T03:00:00+00:00"},
        ]
        if date_q:
            all_rows = [r for r in all_rows if r["deliveryDate"] == date_q]
        return ok({"data": all_rows, "total": len(all_rows)})

    if path.startswith("/v1/admin/milk-vendor/deliveries"):
        if request.method == "DELETE":
            return httpx.Response(204)
        return ok({"id": "md-1"})

    # --- Modules 04.08/04.09: transporter + women hub admin surfaces ---
    if path == "/v1/admin/transport/vehicles" and request.method == "GET":
        return ok({"data": [
            {"id": "veh-1", "vehicleNo": "MH-12-AB-1234", "type": "truck", "ownerId": "u-2", "ownerName": "Broker Vijay", "ownerPhone": "+919888888888", "capacityTonnes": 8, "docStatus": "verified", "assignedDriverName": "Ramesh Driver", "driverPhone": "+91990000001", "permitType": "State Permit", "perKmRate": 35, "availableNow": True, "createdAt": "2026-11-20T06:00:00+00:00"},
            {"id": "veh-2", "vehicleNo": "MH-14-CD-5678", "type": "pickup", "ownerId": "u-2", "ownerName": "Broker Vijay", "ownerPhone": "+919888888888", "capacityTonnes": 1.5, "docStatus": "pending", "availableNow": False, "createdAt": "2026-11-28T06:00:00+00:00"},
            {"id": "veh-3", "vehicleNo": "MH-16-EF-9012", "type": "truck", "ownerId": "u-2", "ownerName": "Broker Vijay", "ownerPhone": "+919888888888", "capacityTonnes": 10, "docStatus": "suspended", "createdAt": "2026-10-01T06:00:00+00:00"},
        ], "total": 3})

    if path == "/v1/admin/transport/vehicles" and request.method == "POST":
        return ok({"id": "veh-new"})

    if path.startswith("/v1/admin/transport/vehicles/"):
        return ok({"id": "veh-1", "docStatus": "suspended"})

    if path == "/v1/admin/transport/drivers" and request.method == "GET":
        return ok({"data": [
            {"id": "d-1", "name": "Ramesh Driver", "phone": "+91990000001", "fleetOwnerId": "u-2", "primaryProfile": "driver", "status": "active", "createdAt": "2026-11-01T06:00:00+00:00"},
            {"id": "d-2", "name": "Suresh Driver", "phone": "+91990000002", "fleetOwnerId": "u-2", "primaryProfile": "driver", "status": "active", "createdAt": "2026-11-10T06:00:00+00:00"},
        ], "total": 2})

    if path.startswith("/v1/admin/transport/drivers/"):
        return ok({"id": "d-1"})

    if path == "/v1/admin/transport/load-board" and request.method == "GET":
        return ok({"data": [
            {"id": "load-1", "posterId": "u-1", "goods": "Tomato", "targetFare": 4500, "pickupDate": "2026-12-02", "status": "open", "createdAt": "2026-11-28T06:00:00+00:00"},
            {"id": "load-2", "posterId": "u-1", "goods": "Wheat", "targetFare": 5200, "pickupDate": "2026-12-01", "status": "matched", "createdAt": "2026-11-25T06:00:00+00:00"},
            {"id": "load-3", "posterId": "u-1", "goods": "Onion", "targetFare": 3000, "pickupDate": "2026-10-05", "status": "fulfilled", "createdAt": "2026-10-01T06:00:00+00:00"},
        ], "total": 3})

    if path.startswith("/v1/admin/transport/load-board/"):
        return ok({"id": "load-1", "status": "suspended"})

    if path == "/v1/admin/transport/trip-pnl" and request.method == "GET":
        return ok({"data": [
            {"id": "tp-1", "fare": 4500, "expenseTotalRupees": 3800, "expenseTotals": {"diesel": 3000, "tolls": 800}, "profitRupees": 700, "marginPct": 15.6, "status": "delivered", "createdAt": "2026-11-28T06:00:00+00:00"},
            {"id": "tp-2", "fare": 5200, "expenseTotalRupees": 5600, "expenseTotals": {"diesel": 4800, "tolls": 500, "driver": 300}, "profitRupees": -400, "marginPct": -7.7, "status": "delivered", "createdAt": "2026-11-24T06:00:00+00:00"},
        ], "total": 2})

    if path == "/v1/admin/women-hub/businesses" and request.method == "GET":
        if auth != "Bearer at-1":
            return httpx.Response(401, json={"error": {"code": "UNAUTHORIZED", "message": "missing or invalid token"}})
        rows = [
            {"id": "wb-1", "name": "Sunita Papad Udyog", "ownerUid": "u-1", "ownerName": "Sunita Deshmukh", "category": "Food Processing", "serviceArea": "Pimpri", "location": "Pimpri, Pune", "village": "Pimpri", "district": "Pune", "status": "active", "ratingAvg": 4.5, "ratingCount": 3, "createdAt": "2026-11-01T00:00:00+00:00", "enquiryCount": 2, "productCount": 1},
            {"id": "wb-2", "name": "Meena Boutique", "ownerUid": "u-2", "ownerName": "Meena Joshi", "category": "Tailoring", "serviceArea": "Wakad", "location": "Wakad, Pune", "village": "Wakad", "district": "Pune", "status": "paused", "ratingAvg": 0.0, "ratingCount": 0, "createdAt": "2026-12-01T00:00:00+00:00", "enquiryCount": 1, "productCount": 0},
        ]
        if request.url.params.get("status"):
            rows = [r for r in rows if r["status"] == request.url.params["status"]]
        if request.url.params.get("q"):
            needle = request.url.params["q"].lower()
            rows = [r for r in rows if needle in (r["name"] + r["ownerName"] + r["category"]).lower()]
        return ok({"data": rows, "total": len(rows), "page": 1, "pageSize": 50})

    if path.startswith("/v1/admin/women-hub/businesses/") and request.method == "GET":
        if auth != "Bearer at-1":
            return httpx.Response(401, json={"error": {"code": "UNAUTHORIZED", "message": "missing or invalid token"}})
        bid = path.rsplit("/", 1)[-1]
        if bid == "wb-missing":
            return httpx.Response(404, json={"error": {"code": "NOT_FOUND", "message": "business not found"}})
        return ok({
            "business": {"id": bid, "name": "Sunita Papad Udyog", "ownerName": "Sunita Deshmukh", "category": "Food Processing", "status": "active", "description": "Home-made papad", "productCount": 1, "enquiryCount": 2, "pendingEnquiries": 1, "respondedEnquiries": 1, "createdAt": "2026-11-01T00:00:00+00:00"},
            "recentEnquiries": [{"id": "enq-1", "businessId": bid, "businessName": "Sunita Papad Udyog", "fromName": "Ram Patil", "productName": "Masala Papad", "quantity": "5 kg", "message": "Rate?", "status": "pending", "response": None, "createdAt": "2026-12-02T00:00:00+00:00"}],
        })

    if path == "/v1/admin/women-hub/enquiries" and request.method == "GET":
        if auth != "Bearer at-1":
            return httpx.Response(401, json={"error": {"code": "UNAUTHORIZED", "message": "missing or invalid token"}})
        rows = [
            {"id": "enq-2", "businessId": "wb-2", "businessName": "Meena Boutique", "fromUid": "u-f2", "fromName": "Bala Farmer", "productName": "", "quantity": "", "message": "Blouse stitching charges?", "status": "responded", "response": "\u20b9300 plain", "createdAt": "2026-12-03T00:00:00+00:00", "respondedAt": "2026-12-03T06:00:00+00:00"},
            {"id": "enq-1", "businessId": "wb-1", "businessName": "Sunita Papad Udyog", "fromUid": "u-f1", "fromName": "Ram Patil", "productName": "Masala Papad", "quantity": "5 kg", "message": "Rate for 5 kg?", "status": "pending", "response": None, "createdAt": "2026-12-02T00:00:00+00:00"},
        ]
        if request.url.params.get("status"):
            rows = [r for r in rows if r["status"] == request.url.params["status"]]
        if request.url.params.get("businessId"):
            rows = [r for r in rows if r["businessId"] == request.url.params["businessId"]]
        return ok({"data": rows, "total": len(rows), "page": 1, "pageSize": 50})

    if path == "/v1/admin/women-hub/income" and request.method == "GET":
        return ok({"data": [
            {"id": "wi-1", "ownerUid": "u-1", "enterpriseName": "Pickle Unit", "category": "pickles", "month": "2026-11", "revenuePaisa": 50000, "costPaisa": 30000, "profitPaisa": 20000, "updatedAt": "2026-11-28T06:00:00+00:00"},
            {"id": "wi-2", "ownerUid": "u-2", "enterpriseName": "Papad Unit", "category": "papad", "month": "2026-11", "revenuePaisa": 30000, "costPaisa": 18000, "profitPaisa": 12000, "updatedAt": "2026-11-25T06:00:00+00:00"},
        ], "total": 2})

    if path == "/v1/admin/women-hub/income" and request.method == "POST":
        return ok({"id": "wi-new"})

    if path.startswith("/v1/admin/women-hub/income/"):
        return ok({"id": "wi-1"})

    if path == "/v1/admin/women-hub/gardens" and request.method == "GET":
        return ok({"data": [
            {"id": "wg-1", "ownerUid": "u-1", "name": "Chilli", "planCategory": "kitchen", "season": "winter", "sownOn": "2026-11-20", "stage": "sowing"},
            {"id": "wg-2", "ownerUid": "u-1", "name": "Tomato", "planCategory": "kitchen", "season": "winter", "sownOn": "2026-11-10", "stage": "vegetative"},
            {"id": "wg-3", "ownerUid": "u-2", "name": "Chilli", "planCategory": "terrace", "season": "monsoon", "sownOn": "2026-08-01", "stage": "harvest"},
        ], "total": 3})

    if path == "/v1/admin/women-hub/gardens" and request.method == "POST":
        return ok({"id": "wg-new"})

    if path.startswith("/v1/admin/women-hub/gardens/"):
        return ok({"id": "wg-1"})

    if path == "/v1/admin/women-hub/ledgers" and request.method == "GET":
        pnl_rows = [
            {"id": "c-1", "customer": "Asha", "businessId": "wb-1", "ownerUid": "u-1", "incomePaisa": 20000, "expensePaisa": 12000, "profitPaisa": 8000, "remainingPaisa": 5000, "records": 3, "updatedAt": "2026-11-28T06:00:00+00:00"},
            {"id": "c-2", "customer": "Bela", "businessId": "wb-1", "ownerUid": "u-1", "incomePaisa": 15000, "expensePaisa": 10000, "profitPaisa": 5000, "remainingPaisa": 0, "records": 2, "updatedAt": "2026-11-05T06:00:00+00:00"},
        ]
        return ok({
            "data": pnl_rows, "total": 2, "page": 1, "pageSize": 50,
            "tabsData": {
                "pnl": {"rows": pnl_rows, "total": 2},
                "remaining": {"rows": sorted(pnl_rows, key=lambda r: r["remainingPaisa"], reverse=True), "total": 2},
                "payments": {"rows": [{"customer": "Asha", "customerId": "c-1", "amountPaisa": 5000, "type": "payment", "date": "2026-11-28", "createdAt": "2026-11-28T06:00:00+00:00", "note": "cash"}], "total": 1},
            },
        })

    if path == "/v1/admin/women-hub/ledgers/customers" and request.method == "POST":
        return ok({"id": "c-new"})

    if path.startswith("/v1/admin/women-hub/ledgers/"):
        return ok({"id": "c-1"})

    # --- Module 05: common features (ads pause/resume, order force-cancel) ---
    if path == "/v1/admin/ads" and request.method == "GET":
        return ok({"data": [
            {"id": "ad-1", "headline": "Drip Promo", "advertiserName": "Er. Ramesh", "advertiserPersona": "instructor", "targetType": "course", "placement": "sidebar_card", "impressions": 9000, "clicks": 450, "spentRupees": 1500, "status": "active", "startDate": "2026-11-20", "createdAt": "2026-11-20T06:00:00+00:00"},
            {"id": "ad-2", "headline": "Tractor Sale", "advertiserName": "Sham Equipment", "advertiserPersona": "equipmentowner", "targetType": "product", "placement": "feed", "impressions": 4000, "clicks": 100, "spentRupees": 700, "status": "paused", "startDate": "2026-10-01", "createdAt": "2026-10-01T06:00:00+00:00"},
        ], "total": 2})

    if path == "/v1/admin/ads/ghost-ad/approve":
        return httpx.Response(404, json={"error": {"code": "NOT_FOUND", "message": "ad not found", "fieldErrors": {}}})

    if path.startswith("/v1/admin/ads/"):
        return ok({"success": True, "ad": {"id": "ad-1", "status": "paused"}})

    if path.startswith("/v1/admin/marketplace/orders/"):
        return ok({"success": True, "order": {"id": "mo-1", "status": "cancelled"}})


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
