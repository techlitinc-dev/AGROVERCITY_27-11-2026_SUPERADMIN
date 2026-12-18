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
    # My Crops includes manual + AI plans + soft-deleted rows; KPIs count active only
    assert body["total"] == 5
    assert body["kpis"]["registered"] == 4
    assert body["kpis"]["growing"] == 3
    assert body["kpis"]["harvested"] == 1
    assert body["kpis"]["hectares"] == 4.5  # deleted cc-5's 1.0 acre excluded
    assert {row["source"] for row in body["rows"]} == {"AI Plan", "Manual"}
    assert all(row["_user"]["id"] in ("u-1", "u-2") for row in body["rows"])
    deleted_row = next(r for r in body["rows"] if r["id"] == "cc-5")
    assert deleted_row["isDeleted"] is True
    assert deleted_row["status"] == "deleted"
    assert deleted_row["deletedByRole"] == "farmer"
    wheat_row = next(r for r in body["rows"] if r["id"] == "cc-1")
    assert wheat_row["npk"]["source"] == "calculated"
    assert wheat_row["npk"]["ureaKgPerAcre"] == 69.6

    manual = client.get("/api/personas/farmer/crops?source=manual", headers=AUTH).json()
    assert manual["total"] == 3
    planner = client.get("/api/personas/farmer/crops?source=planner", headers=AUTH).json()
    assert planner["total"] == 2
    active = client.get("/api/personas/farmer/crops?status=active", headers=AUTH).json()
    assert active["total"] == 4
    assert all(not r["isDeleted"] for r in active["rows"])
    deleted = client.get("/api/personas/farmer/crops?status=deleted", headers=AUTH).json()
    assert deleted["total"] == 1
    assert deleted["rows"][0]["id"] == "cc-5"
    assert deleted["kpis"]["registered"] == 4


def test_farmer_produce_view(client):
    r = client.get("/api/personas/farmer/produce", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"listings30d": 2, "live": 1, "sold": 1, "qtySold30d": 25.0}
    lot1 = next(row for row in body["rows"] if row["id"] == "lot-1")
    assert lot1["_user"] == {"id": "u-1", "name": "", "phone": "", "persona": "farmer"}
    assert lot1["variety"] == "Bhagwa"
    assert lot1["grade"] == "A"
    assert lot1["harvestDate"] == "2026-11-27"
    assert lot1["locationLabel"] == "Niphad, Niphad Phata"
    assert lot1["photoCount"] == 1
    assert lot1["expectedRate"] == 1500
    assert body["cropOptions"] == [{"value": "Onion", "label": "Onion (1)"}, {"value": "Tomato", "label": "Tomato (1)"}]
    assert body["gradeOptions"] == [{"value": "A", "label": "Grade A (1)"}]

    by_crop = client.get("/api/personas/farmer/produce?crop=tomato", headers=AUTH).json()
    assert by_crop["total"] == 1
    assert by_crop["rows"][0]["id"] == "lot-1"
    by_grade = client.get("/api/personas/farmer/produce?grade=B", headers=AUTH).json()
    assert by_grade["total"] == 0
    by_status = client.get("/api/personas/farmer/produce?status=sold", headers=AUTH).json()
    assert by_status["total"] == 1
    assert by_status["rows"][0]["id"] == "lot-2"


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
    assert body["kpis"] == {"requests30d": 1, "openRequests": 1, "activeRentals": 1, "revenue30d": 900.0}
    demands = body["tabsData"]["demands"]["rows"]
    bookings = body["tabsData"]["bookings"]["rows"]
    assert len(demands) == 1
    assert len(bookings) == 3
    d = demands[0]
    assert d["id"] == "eqd-1"
    assert d["_user"]["id"] == "u-1"
    assert d["_user"]["persona"] == "farmer"
    assert d["machineType"] == "Tractor"
    assert d["period"] == "16/12/2026 – 18/12/2026"
    assert d["village"] == "Satpur"
    assert d["budgetPerHourRupees"] == 1000
    assert d["quoteCount"] == 1
    assert d["lowestQuoteRupees"] == 950
    assert d["quotes"][0]["ownerName"] == "Vijay Owner"
    assert bookings[0]["period"].endswith("Morning") or bookings[0]["period"].endswith("Full day")
    assert all(b["_user"]["id"] in ("u-1", "u-2") for b in bookings)
    assert {o["value"] for o in body["machineTypeOptions"]} == {"Tractor", "Swaraj Tractor", "Thresher T-2"}

    open_only = client.get("/api/personas/farmer/rent-machinery?status=open", headers=AUTH).json()
    assert open_only["tabsData"]["demands"]["total"] == 1
    assert open_only["tabsData"]["bookings"]["total"] == 0
    tractor_only = client.get("/api/personas/farmer/rent-machinery?machineType=Swaraj", headers=AUTH).json()
    assert tractor_only["tabsData"]["demands"]["total"] == 0
    assert tractor_only["tabsData"]["bookings"]["total"] == 2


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
