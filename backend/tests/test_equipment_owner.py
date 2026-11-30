"""Module 04.03 — Equipment Owner gateway tests (mocked upstream)."""

import json

from app.routers.operations import FEATURES_BY_KEY

AUTH = {"Authorization": "Bearer at-1"}


def test_overview_kpis(client):
    r = client.get("/api/personas/equipment-owner/overview", headers=AUTH)
    assert r.status_code == 200
    k = r.json()["kpis"]
    assert k["totalOwners"] == 0  # mock users are farmer/broker
    assert k["equipmentListed"] == 2
    assert k["bookings30d"] == 3
    assert k["bookingValue30d"] == 6300.0
    assert k["utilizationPct"] == 100
    assert k["pendingRequests"] == 1


def test_booking_requests_view(client):
    r = client.get("/api/personas/equipment-owner/booking-requests", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"pending": 1, "accepted": 1, "declined": 0, "expired": 0}
    assert len(body["rows"]) == 3
    # farmer enrichment came through the users/{id}/summary mock
    assert body["rows"][0]["_user"]["phone"] == "+919999999999"


def test_schedule_view(client):
    r = client.get("/api/personas/equipment-owner/schedule", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["idleUnits"] == 0
    assert body["kpis"]["upcomingReturns"] == 0
    rows = {row["id"]: row for row in body["rows"]}
    assert rows["eq-1"]["utilizationPct"] == 3  # 1 accepted booked day / 30 (pending excluded)
    assert rows["eq-2"]["bookings30d"] == 1


def test_equipment_view_kpis(client):
    r = client.get("/api/personas/equipment-owner/equipment", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"listed": 2, "live": 1, "pendingApproval": 1, "suspended": 0}
    assert len(body["rows"]) == 2


def test_progress_view_kpis(client):
    r = client.get("/api/personas/equipment-owner/progress", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["inProgress"] == 1  # accepted booking dated before today
    assert body["kpis"]["delayed"] == 0
    assert body["kpis"]["completed30d"] == 1
    assert body["kpis"]["avgCompletionHours"] == 8.0
    by_id = {row["id"]: row for row in body["rows"]}
    assert by_id["bk-3"]["progressPct"] == 100
    assert by_id["bk-2"]["progressPct"] == 25


def test_ops_registry_has_equipment_features():
    keys = {f.key for f in FEATURES_BY_KEY.values()}
    assert {"equipment_owner_equipment", "equipment_owner_bookings"} <= keys


def test_decline_action_sends_reason_header_and_body(client, tmp_path, monkeypatch):
    import app.audit as audit_module

    audit_file = tmp_path / "audit.jsonl"
    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", audit_file)

    r = client.post(
        "/api/operations/equipment_owner_bookings/decline",
        json={"targetId": "bk-1", "reason": "slot double-booked"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/bookings/bk-1/decline" in c[1])
    assert body["reason"] == "slot double-booked"
    assert headers.get("x-audit-reason") == "slot double-booked"
    assert json.loads(audit_file.read_text().strip())["module"] == "ops/equipment_owner_bookings"


def test_suspend_listing_action(client):
    r = client.post(
        "/api/operations/equipment_owner_equipment/suspend",
        json={"targetId": "eq-1", "reason": "fake documents"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/equipment/eq-1/suspend" in c[1])
    assert body["reason"] == "fake documents"
    assert headers.get("x-audit-reason") == "fake documents"
