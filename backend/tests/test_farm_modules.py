"""Modules 04.04 + 04.05 — Farm Landlord & Farmer gateway tests (mocked upstream)."""

import json

from app.routers.operations import FEATURES_BY_KEY

AUTH = {"Authorization": "Bearer at-1"}


# -------------------------------------------------------------- farm landlord

def test_landlord_overview_kpis(client):
    r = client.get("/api/personas/farm-landlord/overview", headers=AUTH)
    assert r.status_code == 200
    k = r.json()["kpis"]
    assert k["totalLandlords"] == 0  # mock users are farmer/broker
    assert k["landRequests30d"] == 1
    assert k["requestsReceived30d"] == 2
    assert k["connections30d"] == 1
    assert k["fulfilmentRate"] == 33  # 1 accepted of 3 requests


def test_land_requests_view(client):
    r = client.get("/api/personas/farm-landlord/land-requests", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"open": 1, "matched": 0, "leased": 1, "expired": 1}
    assert len(body["rows"]) == 3


def test_requirement_requests_view(client):
    r = client.get("/api/personas/farm-landlord/requirement-requests", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"received30d": 2, "accepted": 1, "declined": 1, "pending": 1}


def test_landlord_connections_view(client):
    r = client.get("/api/personas/farm-landlord/connections", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["total"] == 2
    assert body["kpis"]["mostConnected"] == "Vijay Vyapari"


# -------------------------------------------------------------------- farmer

def test_farmer_overview_kpis(client):
    r = client.get("/api/personas/farmer/overview", headers=AUTH)
    assert r.status_code == 200
    k = r.json()["kpis"]
    assert k["totalFarmers"] == 1
    assert k["kycVerifiedPct"] == 100
    assert k["cropsRegistered"] == 4
    assert k["produceListed30d"] == 2
    assert k["vehicleBookings30d"] == 2


def test_ai_crop_plan_view(client):
    r = client.get("/api/personas/farmer/ai-crop-plan", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["plans30d"] == 2
    assert body["kpis"]["uniqueFarmers"] == 1
    assert body["kpis"]["topCrop"] == "Wheat"
    assert body["kpis"]["avgSteps"] == 4.0
    assert len(body["rows"]) == 2  # planner filter applied upstream


def test_ai_doctor_view(client):
    r = client.get("/api/personas/farmer/ai-doctor", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["consultations30d"] == 1
    assert body["kpis"]["topIssue"] == "Leaf Blight"
    assert body["kpis"]["photoBasedPct"] == 50
    assert body["kpis"]["escalationRate"] == 0
    assert body["metrics"]["lowConfidenceRatePercent"] == 50.0


def test_book_vehicle_view(client):
    r = client.get("/api/personas/farmer/book-vehicle", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"bookings30d": 2, "pending": 1, "completed": 1, "cancelled": 0}


def test_farmer_crops_view(client):
    r = client.get("/api/personas/farmer/crops", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    # My Crops now includes both manual crops and confirmed AI plans (Android sets fromPlanner=True)
    assert body["total"] == 4
    assert body["kpis"]["registered"] == 4
    assert body["kpis"]["growing"] == 3
    assert body["kpis"]["harvested"] == 1
    assert body["kpis"]["hectares"] == 4.5  # (2.0 + 1.5 + 2.5 + 5.0) acres -> 4.5 ha
    assert {row["source"] for row in body["rows"]} == {"AI Plan", "Manual"}
    assert all(row["_user"]["id"] in ("u-1", "u-2") for row in body["rows"])

    manual = client.get("/api/personas/farmer/crops?source=manual", headers=AUTH).json()
    assert manual["total"] == 2
    planner = client.get("/api/personas/farmer/crops?source=planner", headers=AUTH).json()
    assert planner["total"] == 2


def test_farmer_produce_view(client):
    r = client.get("/api/personas/farmer/produce", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"listings30d": 2, "live": 1, "sold": 1, "qtySold30d": 25.0}


def test_rent_land_view(client):
    r = client.get("/api/personas/farmer/rent-land", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["enquiries30d"] == 2
    assert body["kpis"]["leasesSigned"] == 1
    assert body["kpis"]["activeLeases"] == 1
    assert body["kpis"]["avgRent"] == 30000


def test_rent_machinery_view(client):
    r = client.get("/api/personas/farmer/rent-machinery", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["bookings30d"] == 3
    assert body["kpis"]["activeRentals"] == 1
    assert body["kpis"]["completed"] == 1
    assert body["kpis"]["revenue30d"] == 900.0  # one completed rental in the last 30d


def test_vyapari_requirements_farmer_view(client):
    r = client.get("/api/personas/farmer/vyapari-requirements", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["visible"] == 3
    assert body["kpis"]["responses30d"] == 7
    assert body["kpis"]["fulfilmentPct"] == 33


# ------------------------------------------------------------------- registry

def test_ops_registry_has_land_and_crop_features():
    keys = {f.key for f in FEATURES_BY_KEY.values()}
    assert {"farm_landlord_listings", "farm_landlord_lease_requests", "farmer_crop_cycles", "farmer_disease_scans"} <= keys


def test_listing_moderate_action(client, tmp_path, monkeypatch):
    import app.audit as audit_module

    audit_file = tmp_path / "audit.jsonl"
    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", audit_file)

    r = client.post(
        "/api/operations/farm_landlord_listings/moderate",
        json={"targetId": "ll-1", "fields": {"status": "suspended", "reason": "docs unclear"}, "reason": "docs unclear"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/land/listings/ll-1/status" in c[1])
    assert body["status"] == "suspended" and body["reason"] == "docs unclear"
    assert headers.get("x-audit-reason") == "docs unclear"


def test_scan_review_uses_path_params(client):
    r = client.post(
        "/api/operations/farmer_disease_scans/review",
        json={
            "targetId": "s-1",
            "pathParams": {"farmerId": "u-1", "scanId": "s-1"},
            "fields": {"corrected_diagnosis": "Rust", "notify_farmer": "true"},
            "reason": "expert correction",
        },
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "PUT" and "/ai-scanner/scans/" in c[1])
    assert path == "/v1/admin/farmers/u-1/ai-scanner/scans/s-1/review"
    assert body["corrected_diagnosis"] == "Rust" and body["notify_farmer"] is True
    assert headers.get("x-audit-reason") == "expert correction"


def test_lease_request_decline_action(client):
    r = client.post(
        "/api/operations/farm_landlord_lease_requests/decline",
        json={"targetId": "lr-1", "reason": "terms not acceptable"},
    )
    assert r.status_code == 200
    _m, path, _h, body = next(c for c in client.calls if c[0] == "POST" and "/lease-requests/lr-1/decline" in c[1])
    assert body["reason"] == "terms not acceptable"
