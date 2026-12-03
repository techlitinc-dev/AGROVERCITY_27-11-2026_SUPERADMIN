"""Modules 04.06 + 04.07 — Gurukul Instructor & Milk Vendor gateway tests."""

from app.routers.operations import FEATURES_BY_KEY

AUTH = {"Authorization": "Bearer at-1"}


# ---------------------------------------------------------- gurukul instructor

def test_gurukul_overview_kpis(client):
    r = client.get("/api/personas/gurukul-instructor/overview", headers=AUTH)
    assert r.status_code == 200
    k = r.json()["kpis"]
    assert k["totalInstructors"] == 0  # mock users are farmer/broker
    assert k["activeCourses"] == 1
    assert k["totalEnrollments"] == 120
    assert k["questionsAnsweredPct"] == 50


def test_academic_studio_view(client):
    r = client.get("/api/personas/gurukul-instructor/academic-studio", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["published"] == 2
    assert body["kpis"]["drafts"] == 0
    assert body["kpis"]["views30d"] == 340
    assert body["kpis"]["avgRating"] == 4.6


def test_batches_questions_tabs(client):
    r = client.get("/api/personas/gurukul-instructor/batches-questions", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"activeBatches": 1, "totalStudents": 57, "openQuestions": 1, "avgResponseHours": 12.0}
    assert len(body["tabsData"]["batches"]["rows"]) == 2
    assert len(body["tabsData"]["questions"]["rows"]) == 2


def test_course_builder_kpis(client):
    r = client.get("/api/personas/gurukul-instructor/course-builder", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"total": 3, "published": 1, "pendingApproval": 1, "draft": 1}


# --------------------------------------------------------------- milk vendor

def test_milk_vendor_overview_kpis(client):
    r = client.get("/api/personas/milk-vendor/overview", headers=AUTH)
    assert r.status_code == 200
    k = r.json()["kpis"]
    assert k["totalVendors"] == 0
    assert k["activeClients"] == 1
    assert k["dailyVolumeToday"] == 2.0
    assert k["collectionRate"] == 50
    assert k["activeRoutes"] == 1


def test_bills_payments_view(client):
    r = client.get("/api/personas/milk-vendor/bills-payments", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["issuedMonth"] == 2
    assert body["kpis"]["paid"] == 1
    assert body["kpis"]["overdue"] == 1
    assert body["kpis"]["collectionPct"] == 51


def test_clients_view(client):
    r = client.get("/api/personas/milk-vendor/clients", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"] == {"total": 3, "active": 1, "paused": 1, "new30d": 2}


def test_customer_passbook_view(client):
    r = client.get("/api/personas/milk-vendor/customer-passbook", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["entries30d"] == 2
    assert body["kpis"]["advanceBalance"] == 2000.0


def test_delivery_analytics_view(client):
    r = client.get("/api/personas/milk-vendor/delivery-analytics", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["deliveriesToday"] == 1
    assert body["kpis"]["onTimePct"] == 100
    assert body["kpis"]["skipped"] == 1


def test_milk_rates_view(client):
    r = client.get("/api/personas/milk-vendor/milk-rates", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["rateCards"] == 2
    assert body["kpis"]["avgFat"] == 5.4
    assert body["kpis"]["changes30d"] == 1


def test_monthly_billing_view(client):
    r = client.get("/api/personas/milk-vendor/monthly-billing", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["generated"] == 2
    assert body["kpis"]["settled"] == 1
    assert body["kpis"]["disputed"] == 0


def test_punch_sheet_view(client):
    r = client.get("/api/personas/milk-vendor/punch-sheet", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["punchesToday"] == 1
    assert body["kpis"]["missed"] == 1
    assert body["kpis"]["avgQtyLitres"] == 2.0
    assert body["kpis"]["corrections"] == 1


def test_todays_schedule_view(client):
    r = client.get("/api/personas/milk-vendor/todays-schedule", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["stopsDone"] == 1
    assert body["kpis"]["stopsPending"] == 1
    assert body["kpis"]["litresSoFar"] == 2.0


# -------------------------------------------------------------------- registry

def test_ops_registry_has_gurukul_and_milk_features():
    keys = {f.key for f in FEATURES_BY_KEY.values()}
    assert {
        "gurukul_courses", "gurukul_batches", "gurukul_questions",
        "milk_vendor_clients", "milk_vendor_rates", "milk_vendor_bills",
        "milk_vendor_payments", "milk_vendor_deliveries",
    } <= keys


def test_course_suspend_sends_reason_header(client):
    r = client.post(
        "/api/operations/gurukul_courses/suspend",
        json={"targetId": "gc-1", "reason": "copyright content"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/gurukul/courses/gc-1/suspend" in c[1])
    assert body["reason"] == "copyright content"
    assert headers.get("x-audit-reason") == "copyright content"


def test_course_approve_uses_review_endpoint(client):
    r = client.post(
        "/api/operations/gurukul_courses/approve",
        json={"targetId": "gc-2", "reason": "curriculum verified"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/courses/gc-2/review" in c[1])
    # Upstream /v1/admin/courses/{id}/review accepts only publish|reject.
    assert body["action"] == "publish"


def test_question_answer_composite_id(client):
    r = client.post(
        "/api/operations/gurukul_questions/answer",
        json={"targetId": "gc-1/q-2", "fields": {"answer": "30 cm spacing"}, "reason": "standard"},
    )
    assert r.status_code == 200
    _m, path, _h, body = next(c for c in client.calls if c[0] == "PUT" and "/gurukul/questions/" in c[1])
    assert path == "/v1/admin/gurukul/questions/gc-1/q-2"
    assert body["answer"] == "30 cm spacing"


def test_bill_cancel_and_payment_void(client):
    r = client.post(
        "/api/operations/milk_vendor_bills/cancel",
        json={"targetId": "mb-2", "reason": "duplicate bill"},
    )
    assert r.status_code == 200
    r2 = client.post(
        "/api/operations/milk_vendor_payments/void",
        json={"targetId": "mp-1", "reason": "wrong client"},
    )
    assert r2.status_code == 200
    _m, _p, _h, body1 = next(c for c in client.calls if "/bills/mb-2/cancel" in c[1])
    _m, _p, _h, body2 = next(c for c in client.calls if "/payments/mp-1/void" in c[1])
    assert body1["reason"] == "duplicate bill" and body2["reason"] == "wrong client"


def test_delivery_correction(client):
    r = client.post(
        "/api/operations/milk_vendor_deliveries/correct",
        json={"targetId": "md-1", "fields": {"quantityMilliLitres": 2500, "notes": "rechecked with client"}, "reason": "rechecked with client"},
    )
    assert r.status_code == 200
    _m, path, _h, body = next(c for c in client.calls if c[0] == "PUT" and "/deliveries/md-1" in c[1])
    assert body["quantityMilliLitres"] == 2500 and body["notes"] == "rechecked with client"
