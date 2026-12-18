import json

import pytest

from app.routers import users as users_router

AUTH = {"Authorization": "Bearer at-1"}


@pytest.fixture()
def audit_file(tmp_path, monkeypatch):
    import app.audit as audit_module

    path = tmp_path / "admin_audit.jsonl"
    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", path)
    return path


# --- Directory ---


def test_users_directory_proxies_filters(client):
    r = client.get("/api/users?q=ram&page=1&pageSize=25&sort_by=createdAt&order=desc", headers=AUTH)
    assert r.status_code == 200
    assert r.json()["total"] == 2
    method, path, _, _ = client.calls[-1]
    assert (method, path) == ("GET", "/v1/admin/users")


def test_users_stats_adds_verified_pct(client):
    r = client.get("/api/users/stats", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["total_users"] == 2
    assert body["kycVerifiedPct"] == 50.0  # 1 of 2 mocked users verified


def test_user_detail_bundle_sections(client):
    r = client.get("/api/users/u-1", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["userId"] == "u-1"
    assert body["profile"]["data"]["full_name"] == "Ram Singh"
    assert body["activity"]["data"]["productsCount"] == 3
    assert body["kyc"]["error"] is None
    assert body["reviews"]["error"] is None
    paths = [p for _, p, _, _ in client.calls]
    assert "/v1/admin/users/u-1/summary" in paths
    assert "/v1/admin/users/u-1/content/summary" in paths


# --- Audited actions ---


def test_suspend_forwards_reason_and_audits(client, audit_file):
    r = client.post(
        "/api/users/u-1/status",
        json={"action": "suspend", "reason": "fraud investigation"},
        headers=AUTH,
    )
    assert r.status_code == 200
    method, path, headers, body = client.calls[-1]
    assert (method, path) == ("POST", "/v1/admin/users/u-1/status")
    assert body == {"status": "SUSPENDED", "reason": "fraud investigation"}
    assert headers.get("x-audit-reason") == "fraud investigation"
    entry = json.loads(audit_file.read_text().strip().splitlines()[-1])
    assert entry["module"] == "users"
    assert entry["action"] == "suspend"
    assert entry["reason"] == "fraud investigation"


def test_reactivate_audits(client, audit_file):
    r = client.post("/api/users/u-1/status", json={"action": "reactivate", "reason": "cleared after review"}, headers=AUTH)
    assert r.status_code == 200
    entry = json.loads(audit_file.read_text().strip().splitlines()[-1])
    assert entry["action"] == "reactivate"


def test_suspend_invalid_action_rejected(client, audit_file):
    r = client.post("/api/users/u-1/status", json={"action": "delete", "reason": "nope nope"}, headers=AUTH)
    assert r.status_code == 422
    assert not audit_file.exists()


def test_reset_mpin_passthrough_and_audit(client, audit_file):
    r = client.post("/api/users/u-1/reset-mpin", json={"reason": "operator forgot mpin"}, headers=AUTH)
    assert r.status_code == 200
    assert r.json()["tempMpin"] == "4821"
    entry = json.loads(audit_file.read_text().strip().splitlines()[-1])
    assert entry["action"] == "mpin_reset"


# --- KYC queue ---


def test_kyc_queue_proxy(client):
    r = client.get("/api/kyc/queue", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1
    assert body["data"][0]["docId"] == "doc-1"


def test_kyc_verify_audits_with_autonote(client, audit_file):
    r = client.post("/api/kyc/doc-1/verify", json={"comment": "documents clear"}, headers=AUTH)
    assert r.status_code == 200
    method, path, headers, _ = client.calls[-1]
    assert (method, path) == ("POST", "/v1/admin/kyc/doc-1/verify")
    assert headers.get("x-audit-reason") == "kyc_approved - documents clear"
    entry = json.loads(audit_file.read_text().strip().splitlines()[-1])
    assert entry["action"] == "kyc_approved"


def test_kyc_reject_requires_remark(client, audit_file):
    r = client.post("/api/kyc/doc-1/reject", json={"remark": "no"}, headers=AUTH)
    assert r.status_code == 422
    assert not audit_file.exists()

    r = client.post("/api/kyc/doc-1/reject", json={"remark": "blurry document"}, headers=AUTH)
    assert r.status_code == 200
    _, _, headers, body = client.calls[-1]
    assert body == {"remark": "blurry document"}
    assert "kyc_rejected" in headers.get("x-audit-reason")
    entry = json.loads(audit_file.read_text().strip().splitlines()[-1])
    assert entry["action"] == "kyc_rejected"


# --- Superadmin-side user management (add / edit users & KYC) ---


def test_create_user_maps_persona_issues_otp_and_audits(client, audit_file):
    r = client.post(
        "/api/users",
        json={
            "name": "New Operator",
            "phone": "+919812345678",
            "persona": "agriVyapari",
            "state": "Madhya Pradesh",
            "district": "Indore",
            "reason": "onboarding partner account",
        },
        headers=AUTH,
    )
    assert r.status_code == 201
    body = r.json()
    assert body["user"]["id"] == "u-new"
    assert body["initialOtp"] == "4821"
    assert body["warning"] is None

    calls = [(m, p) for m, p, _, _ in client.calls]
    assert ("POST", "/v1/admin/users") in calls
    assert ("POST", "/v1/admin/auth/users/u-new/reset-mpin") in calls
    create = next(c for c in client.calls if c[1] == "/v1/admin/users")
    assert create[3]["primary_role"] == "broker"
    assert create[3]["roles"] == ["broker"]
    assert create[3]["status"] == "ACTIVE"
    assert create[3]["kyc_status"] == "PENDING"
    assert create[2].get("x-audit-reason") == "onboarding partner account"

    entry = json.loads(audit_file.read_text().strip().splitlines()[-1])
    assert entry["module"] == "users"
    assert entry["action"] == "user_created"
    assert entry["target"] == "u-new"
    assert entry["reason"] == "onboarding partner account"


def test_create_user_requires_reason_and_valid_persona(client, audit_file):
    r = client.post(
        "/api/users",
        json={"name": "No Reason", "phone": "+919812345678", "persona": "farmer"},
        headers=AUTH,
    )
    assert r.status_code == 422
    r = client.post(
        "/api/users",
        json={"name": "Bad Persona", "phone": "+919812345678", "persona": "superadmin", "reason": "not allowed"},
        headers=AUTH,
    )
    assert r.status_code == 422
    assert not audit_file.exists()


def test_create_user_upstream_conflict_passthrough_no_audit(client, audit_file):
    r = client.post(
        "/api/users",
        json={"name": "Dup User", "phone": "+919000000000", "persona": "farmer", "reason": "trying duplicate"},
        headers=AUTH,
    )
    assert r.status_code == 409
    assert not audit_file.exists()


def test_create_user_field_validation_envelope(client, audit_file):
    """Invalid input is rejected by the gateway with per-field errors in the
    upstream's error envelope — never a bare 'request validation failed'."""
    r = client.post(
        "/api/users",
        json={"name": "Long Phone", "phone": "+9198765432109999", "persona": "farmer", "reason": "validation envelope test"},
        headers=AUTH,
    )
    assert r.status_code == 422
    body = r.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert "phone" in body["error"]["fieldErrors"]
    assert not audit_file.exists()

    r = client.post(
        "/api/users",
        json={"name": "N" * 101, "phone": "+919876543210", "persona": "farmer", "reason": "validation envelope test"},
        headers=AUTH,
    )
    assert r.status_code == 422
    assert "name" in r.json()["error"]["fieldErrors"]

    r = client.patch("/api/users/u-1/profile", json={"phone": "+9198765432109999", "reason": "bad phone edit"}, headers=AUTH)
    assert r.status_code == 422
    assert "phone" in r.json()["error"]["fieldErrors"]


def test_edit_profile_sends_only_changed_fields_and_audits(client, audit_file):
    r = client.patch(
        "/api/users/u-1/profile",
        json={"state": "Bihar", "district": "Patna", "language": "hi", "reason": "corrected address"},
        headers=AUTH,
    )
    assert r.status_code == 200
    method, path, headers, body = client.calls[-1]
    assert (method, path) == ("PATCH", "/v1/admin/users/u-1/profile")
    assert body == {"state": "Bihar", "district": "Patna", "language": "hi"}
    assert headers.get("x-audit-reason") == "corrected address"
    entry = json.loads(audit_file.read_text().strip().splitlines()[-1])
    assert entry["action"] == "profile_updated"
    assert entry["target"] == "u-1"


def test_edit_profile_requires_a_field_and_reason(client, audit_file):
    r = client.patch("/api/users/u-1/profile", json={"reason": "nothing to change"}, headers=AUTH)
    assert r.status_code == 422
    r = client.patch("/api/users/u-1/profile", json={"state": "Goa"}, headers=AUTH)
    assert r.status_code == 422
    assert not audit_file.exists()


def test_override_kyc_forwards_and_audits(client, audit_file):
    r = client.put(
        "/api/users/u-1/kyc",
        json={
            "status": "RESUBMISSION_REQUESTED",
            "remarks": "upload a clearer photo",
            "document_id": "doc-9",
            "reason": "image unreadable on aadhaar",
        },
        headers=AUTH,
    )
    assert r.status_code == 200
    method, path, headers, body = client.calls[-1]
    assert (method, path) == ("PUT", "/v1/admin/users/u-1/kyc")
    assert body == {"status": "RESUBMISSION_REQUESTED", "remarks": "upload a clearer photo", "document_id": "doc-9"}
    assert headers.get("x-audit-reason") == "image unreadable on aadhaar"
    entry = json.loads(audit_file.read_text().strip().splitlines()[-1])
    assert entry["action"] == "kyc_override"
    assert entry["target"] == "u-1"


def test_override_kyc_rejects_bad_status_and_missing_reason(client, audit_file):
    r = client.put("/api/users/u-1/kyc", json={"status": "BANANA", "reason": "invalid status test"}, headers=AUTH)
    assert r.status_code == 422
    r = client.put("/api/users/u-1/kyc", json={"status": "VERIFIED"}, headers=AUTH)
    assert r.status_code == 422
    assert not audit_file.exists()


def test_override_kyc_upstream_notify_timeout_verifies_and_warns(client, audit_file):
    """The upstream notification pipeline can hang (no timeout). The gateway must
    cap the wait, confirm the status change landed, and say so honestly."""
    r = client.put(
        "/api/users/u-1/kyc",
        json={"status": "RESUBMISSION_REQUESTED", "remarks": "__timeout__", "reason": "notify pipeline hangs upstream"},
        headers=AUTH,
    )
    assert r.status_code == 200
    body = r.json()
    assert body["applied"] is True
    assert "notification" in body["warning"]
    entry = json.loads(audit_file.read_text().strip().splitlines()[-1])
    assert entry["action"] == "kyc_override"
    assert "timed out upstream" in entry["reason"]


# --- Module 04.01 ---


def test_ams_overview_aggregates(client):
    r = client.get("/api/personas/agri-market-seller/overview", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["sellers"] == 7
    assert body["products"]["total"] == 3
    assert body["products"]["error"] is None
    recent = body["products"]["recent"]
    assert [p["id"] for p in recent] == ["p-1", "p-2", "p-3"]
    assert recent[0]["name"] == "Organic Vermicompost 5kg"
    assert recent[0]["price"] == 450
    assert recent[0]["stockQty"] == 20
    assert recent[0]["shopName"] == "Test Agri Shop"
    assert recent[0]["sellerPhone"] == "+919111111111"
    assert body["orders"]["total"] == 0
    assert body["analytics"]["error"] is None


def test_marketplace_products_proxy(client):
    r = client.get("/api/marketplace/products?status=live&search=tomato&page=1&pageSize=10", headers=AUTH)
    assert r.status_code == 200
    assert r.json()["total"] == 4


def test_ams_products_normalizes_android_shape_and_excludes_vyapari(client):
    r = client.get("/api/personas/agri-market-seller/products", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 3
    assert [p["id"] for p in body["data"]] == ["p-1", "p-2", "p-3"]
    p1 = body["data"][0]
    assert p1["name"] == "Organic Vermicompost 5kg"
    assert p1["price"] == 450
    assert p1["mrp"] == 500
    assert p1["stockQty"] == 20
    assert p1["status"] == "active"
    assert p1["stockState"] == "in_stock"
    assert p1["shopName"] == "Test Agri Shop"
    assert p1["sellerName"] == "Seller One"
    assert p1["sellerPhone"] == "+919111111111"
    assert body["data"][1]["stockState"] == "out_of_stock"
    assert body["data"][2]["stockState"] == "low_stock"
    assert body["kpis"] == {"total": 3, "live": 2, "outOfStock": 1, "lowStock": 1, "avgPrice": 280.0}
    assert body["categories"] == ["Organic Inputs", "Seeds"]


def test_ams_products_filters_and_pagination(client):
    base = "/api/personas/agri-market-seller/products"
    assert [p["id"] for p in client.get(f"{base}?status=live", headers=AUTH).json()["data"]] == ["p-1", "p-3"]
    assert [p["id"] for p in client.get(f"{base}?status=out_of_stock", headers=AUTH).json()["data"]] == ["p-2"]
    assert [p["id"] for p in client.get(f"{base}?status=low_stock", headers=AUTH).json()["data"]] == ["p-3"]
    assert [p["id"] for p in client.get(f"{base}?category=seeds", headers=AUTH).json()["data"]] == ["p-3"]
    assert [p["id"] for p in client.get(f"{base}?search=neem", headers=AUTH).json()["data"]] == ["p-2"]
    assert [p["id"] for p in client.get(f"{base}?search=9111111111", headers=AUTH).json()["data"]] == ["p-1", "p-3"]
    # Vyapari product is not reachable via AMS search
    assert client.get(f"{base}?search=DAP", headers=AUTH).json()["total"] == 0

    page1 = client.get(f"{base}?page=1&pageSize=2", headers=AUTH).json()
    page2 = client.get(f"{base}?page=2&pageSize=2", headers=AUTH).json()
    assert [p["id"] for p in page1["data"]] == ["p-1", "p-2"]
    assert [p["id"] for p in page2["data"]] == ["p-3"]
    assert page1["total"] == 3 and page2["total"] == 3


def test_ams_shops_proxy_real_shop_profiles(client):
    r = client.get("/api/personas/agri-market-seller/shops", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 2
    assert body["data"][0]["shopName"] == "Test Agri Shop"
    assert body["data"][0]["status"] == "active"
    # search matches shop/owner/phone across the proxied rows
    r2 = client.get("/api/personas/agri-market-seller/shops?search=suspended", headers=AUTH)
    assert r2.json()["total"] == 1
    assert r2.json()["data"][0]["status"] == "suspended"


# --- Per-user activity, logins, sessions, audit trail ---


def test_user_activities_proxy(client):
    r = client.get("/api/users/u-1/activities?page=1&limit=50", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    acts = body["activities"]
    assert body["total"] == len(acts)
    assert body["total"] >= 10
    types = {a["eventType"] for a in acts}
    assert {
        "LOGIN_SUCCESS", "CROP_REGISTERED", "CROP_DELETED", "LOT_CREATED",
        "VEHICLE_BOOKING", "EQUIPMENT_BOOKING", "CROP_SCAN", "DIARY_ENTRY",
    } <= types
    # Newest first, with human-readable summaries, and never another user's rows
    stamps = [a["timestamp"] for a in acts]
    assert stamps == sorted(stamps, reverse=True)
    assert any(a["eventType"] == "CROP_REGISTERED" and "Wheat" in a["summary"] for a in acts)
    assert any(a["eventType"] == "CROP_DELETED" and "Bajra" in a["summary"] and "farmer" in a["summary"] for a in acts)
    assert not any("cc-4" in a["id"] for a in acts)  # u-2's crop excluded

    page1 = client.get("/api/users/u-1/activities?page=1&limit=5", headers=AUTH).json()
    page2 = client.get("/api/users/u-1/activities?page=2&limit=5", headers=AUTH).json()
    assert len(page1["activities"]) == 5
    assert page1["total"] == body["total"]
    assert {a["id"] for a in page1["activities"]}.isdisjoint({a["id"] for a in page2["activities"]})


def test_user_logins_proxy_includes_device_and_ip(client):
    r = client.get("/api/users/u-1/logins", headers=AUTH)
    assert r.status_code == 200
    logins = r.json()["logins"]
    assert logins[0]["device"] == "Android Smartphone"
    assert logins[0]["ipAddress"] == "203.0.113.10"
    assert logins[0]["geoLocation"] == "Pune, Maharashtra, IN"
    assert logins[1]["status"] == "FAILED"


def test_user_sessions_proxy(client):
    r = client.get("/api/users/u-1/sessions", headers=AUTH)
    assert r.status_code == 200
    sessions = r.json()["sessions"]
    assert sessions[0]["isCurrent"] is True
    assert sessions[0]["ipAddress"] == "203.0.113.10"


def test_user_audit_trail_proxy(client):
    r = client.get("/api/users/u-1/audit-trail", headers=AUTH)
    assert r.status_code == 200
    assert r.json()["auditTrail"][0]["action"] == "kyc_override"


def test_sessions_revoke_forwards_and_audits(client, audit_file):
    r = client.post("/api/users/u-1/sessions/revoke", json={"reason": "device reported stolen"}, headers=AUTH)
    assert r.status_code == 200
    method, path, headers, body = client.calls[-1]
    assert (method, path) == ("POST", "/v1/admin/users/u-1/sessions/revoke")
    assert body == {"session_id": "all"}
    assert headers.get("x-audit-reason") == "device reported stolen"
    entry = json.loads(audit_file.read_text().strip().splitlines()[-1])
    assert entry["module"] == "users"
    assert entry["action"] == "sessions_revoked"
    assert "device reported stolen" in entry["reason"]


def test_sessions_revoke_single_session(client):
    r = client.post(
        "/api/users/u-1/sessions/revoke",
        json={"reason": "unknown device", "session_id": "sess-2"},
        headers=AUTH,
    )
    assert r.status_code == 200
    _m, _p, _h, body = client.calls[-1]
    assert body == {"session_id": "sess-2"}
