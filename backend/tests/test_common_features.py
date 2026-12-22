import json
"""Module 05 (05.01/05.02) — Common features: Ads & Promotions, Agri Market."""

from app.routers.operations import FEATURES_BY_KEY

AUTH = {"Authorization": "Bearer at-1"}


def test_ads_promotions_kpis(client):
    r = client.get("/api/common/ads-promotions", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    # ad-1 (11-20) is inside the 30d window; ad-2 (10-01) is outside
    assert body["kpis"]["activeCampaigns"] == 1
    assert body["kpis"]["impressions30d"] == 9000
    assert body["kpis"]["clicks30d"] == 450
    assert body["kpis"]["ctrPct"] == 5.0
    assert body["kpis"]["spend30d"] == 1500
    assert len(body["rows"]) == 2


def test_ads_persona_filter(client):
    r = client.get("/api/common/ads-promotions?personas=gurukulInstructor", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert len(body["rows"]) == 1
    assert body["rows"][0]["id"] == "ad-1"

    r2 = client.get("/api/common/ads-promotions?personas=equipmentOwner,transporter", headers=AUTH)
    assert [row["id"] for row in r2.json()["rows"]] == ["ad-2"]


def test_ads_pause_resume_actions(client):
    r = client.post(
        "/api/operations/ads_campaigns/pause",
        json={"targetId": "ad-1", "reason": "policy violation"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/ads/ad-1/pause" in c[1])
    assert body["reason"] == "policy violation"
    assert headers.get("x-audit-reason") == "policy violation"

    r2 = client.post(
        "/api/operations/ads_campaigns/resume",
        json={"targetId": "ad-1", "reason": "resolved"},
    )
    assert r2.status_code == 200
    assert any(c[0] == "POST" and "/ads/ad-1/resume" in c[1] for c in client.calls)


def test_agri_market_kpis_and_tabs(client):
    r = client.get("/api/common/agri-market", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["gmv30d"] == 125000
    assert body["kpis"]["orders30d"] == 42
    assert body["kpis"]["sellersActive"] == 7
    assert body["kpis"]["aov"] == 2976.0
    assert body["kpis"]["returnRate"] == 2.4
    tabs = body["tabsData"]
    assert set(tabs.keys()) == {"products", "orders"}
    assert len(tabs["orders"]["rows"]) == 0  # orders mock list is empty


def test_agri_market_force_cancel_action(client):
    r = client.post(
        "/api/operations/marketplace_orders/force_cancel",
        json={"targetId": "mo-1", "reason": "fraud order"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/orders/mo-1/cancel" in c[1])
    assert body["reason"] == "fraud order"
    assert headers.get("x-audit-reason") == "fraud order"


def test_ops_registry_has_ads_campaigns():
    keys = {f.key for f in FEATURES_BY_KEY.values()}
    assert "ads_campaigns" in keys


def test_news_audio_kpis_and_type_filter(client):
    r = client.get("/api/common/agriculture-news-audio", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["items30d"] == 2  # published + within 30d
    assert len(body["rows"]) == 3

    r2 = client.get("/api/common/agriculture-news-audio?type=audio", headers=AUTH)
    rows = r2.json()["rows"]
    assert len(rows) == 1 and rows[0]["id"] == "n-1"


def test_ai_analysis_kpis(client):
    r = client.get("/api/common/ai-analysis", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["runs30d"] == 2
    assert body["kpis"]["avgLatencyMs"] == 1800
    assert body["kpis"]["failureRate"] == 50
    assert body["kpis"]["topModule"] == "mandi"
    assert body["kpis"]["topModuleLabel"] == "Mandi Advisory"
    assert body["kpis"]["uniqueUsers"] is None  # anonymized upstream
    assert {t["value"] for t in body["analysisTypes"]} == {"mandi", "weather"}
    assert all(r["moduleLabel"] for r in body["rows"])


def test_news_unpublish_action(client):
    r = client.post(
        "/api/operations/news/unpublish",
        json={"targetId": "n-1", "reason": "misinformation"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "PUT" and "/content/news/n-1" in c[1])
    assert body["status"] == "unpublished"
    assert headers.get("x-audit-reason") == "misinformation"


def test_ai_run_prune_action(client):
    r = client.post(
        "/api/operations/ai_analysis_runs/delete",
        json={"targetId": "ai-1", "reason": "test data cleanup"},
    )
    assert r.status_code == 200
    _m, path, headers, _b = next(c for c in client.calls if c[0] == "DELETE" and "/analysis-runs/ai-1" in c[1])
    assert headers.get("x-audit-reason") == "test data cleanup"


def test_ai_crop_scanner_kpis(client):
    r = client.get("/api/common/ai-crop-scanner", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["scans30d"] == 1  # only s-1 is within 30d
    assert body["kpis"]["uniqueUsers"] == 1
    assert body["kpis"]["topIssue"] == "Leaf Blight"
    assert body["kpis"]["lowConfPct"] == 0
    assert body["kpis"]["flaggedWrongPct"] == 100  # s-1 carries an adminFlag
    assert body["rows"][0]["_user"]["name"] == "Ram Singh"  # enrichment


def test_scan_flag_action(client):
    r = client.post(
        "/api/operations/ai_crop_scans/flag",
        json={"targetId": "s-1", "reason": "lab verified wrong"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/advisory/scans/s-1/flag" in c[1])
    assert body["reason"] == "lab verified wrong"
    assert headers.get("x-audit-reason") == "lab verified wrong"


def test_climate_kpis(client):
    r = client.get("/api/common/climate", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["lookups30d"] == 2
    assert body["kpis"]["regionsCovered"] == 2
    assert body["kpis"]["uniqueUsers"] == 2
    assert body["kpis"]["alertViews"] == 1
    assert body["kpis"]["topRegion"] == "Nagpur"


def test_climate_state_filter_and_prune(client):
    r = client.get("/api/common/climate?state=maharashtra", headers=AUTH)
    assert [row["id"] for row in r.json()["rows"]] == ["wl-1", "wl-3"]

    r2 = client.post(
        "/api/operations/climate_lookups/delete",
        json={"targetId": "wl-3", "reason": "old entry cleanup"},
    )
    assert r2.status_code == 200
    _m, path, headers, _b = next(c for c in client.calls if c[0] == "DELETE" and "/climate/lookups/wl-3" in c[1])
    assert headers.get("x-audit-reason") == "old entry cleanup"


def test_ops_registry_has_scanner_and_climate():
    keys = {f.key for f in FEATURES_BY_KEY.values()}
    assert {"ai_crop_scans", "climate_lookups"} <= keys


def test_coins_rewards_kpis_and_tabs(client):
    r = client.get("/api/common/coins-rewards", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    k = body["kpis"]
    assert k["inCirculation"] == 1290  # 1250 (u-1) + 40 (u-2)
    assert k["earned30d"] == 1250  # 500 + 750 within 30d
    assert k["spent30d"] == 200
    assert k["adjustments30d"] == 1  # admin-sourced within 30d
    assert k["liabilityRupees"] is None  # no official conversion upstream
    tabs = body["tabsData"]
    assert set(tabs.keys()) == {"ledger", "balances"}
    u1 = next(b for b in tabs["balances"]["rows"] if b["userId"] == "u-1")
    assert u1["lifetimeEarned"] == 600 and u1["lifetimeSpent"] == 200


def test_coins_entry_type_filter(client):
    r = client.get("/api/common/coins-rewards?entry_type=adjustment", headers=AUTH)
    rows = r.json()["rows"]
    assert len(rows) == 1 and rows[0]["id"] == "le-3"


def test_coin_adjust_action(client):
    r = client.post(
        "/api/operations/coin_adjustments/adjust",
        json={"fields": {"uid": "u-1", "deltaCoins": "-300"}, "reason": "support correction for duplicate reward"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/gamification/adjust" in c[1])
    assert body["uid"] == "u-1" and body["deltaCoins"] == -300
    assert headers.get("x-audit-reason") == "support correction for duplicate reward"


def test_courses_common_kpis_and_tabs(client):
    r = client.get("/api/common/courses", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    k = body["kpis"]
    assert k["coursesLive"] == 1
    assert k["enrollments30d"] == 2
    assert k["completions30d"] == 1
    assert k["completionRate"] == 33
    assert k["revenue30d"] == 499
    assert k["pendingCertificates"] == 1
    tabs = body["tabsData"]
    assert set(tabs.keys()) == {"courses", "enrollments", "certificates"}
    assert tabs["enrollments"]["rows"][0]["certificateId"] == "CERT-GS-GC1-ABC123"
    assert tabs["certificates"]["rows"][0]["certificateStatus"] == "pending_admin"


def test_gurukul_certificate_generate_action_and_certificate_view(client):
    r = client.post(
        "/api/operations/gurukul_certificates/generate",
        json={"targetId": "u-1_gc-1", "fields": {"customNote": "Verified in person"}, "reason": "learner completed, instructor unreachable"},
    )
    assert r.status_code == 200
    assert r.json()["certificateStatus"] == "pending_admin"
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/gurukul/certificates/u-1_gc-1/generate" in c[1])
    assert body["customNote"] == "Verified in person"
    assert headers.get("x-audit-reason") == "learner completed, instructor unreachable"

    view = client.get("/api/operations/gurukul/certificate-view?certificateId=CERT-GS-GC1-ABC123", headers=AUTH)
    assert view.status_code == 200
    payload = view.json()
    assert payload["recipientName"] == "Ram Singh"
    assert payload["certificateId"] == "CERT-GS-GC1-ABC123"
    assert payload["verificationUrl"].endswith("CERT-GS-GC1-ABC123")

    # Unverified certificate relays the upstream 403; missing param -> 422.
    blocked = client.get("/api/operations/gurukul/certificate-view?certificateId=CERT-PENDING", headers=AUTH)
    assert blocked.status_code == 403
    blank = client.get("/api/operations/gurukul/certificate-view", headers=AUTH)
    assert blank.status_code == 422


def test_courses_enrollments_tab_enriches_learner_and_course(client):
    r = client.get("/api/common/courses", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    enrollments = body["tabsData"]["enrollments"]["rows"]
    by_id = {e["id"]: e for e in enrollments}
    assert by_id["enr-1"]["courseTitle"] == "Organic Farming 101"
    assert by_id["enr-1"]["learnerPhone"] == "+919876543210"
    assert by_id["enr-2"]["courseTitle"] == "Soil Health Masterclass"
    # dynamic options feed the Course filter dropdown
    options = {o["value"]: o["label"] for o in body["courseOptions"]}
    assert options["gc-1"] == "Organic Farming 101"
    assert options["gc-3"] == "Draft Course"


def test_courses_common_course_filter_narrows_all_tabs(client):
    r = client.get("/api/common/courses?course=gc-1", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert [c["id"] for c in body["tabsData"]["courses"]["rows"]] == ["gc-1"]
    assert {e["id"] for e in body["tabsData"]["enrollments"]["rows"]} == {"enr-1", "enr-3"}
    assert all(e["courseTitle"] == "Organic Farming 101" for e in body["tabsData"]["enrollments"]["rows"])
    assert [c["id"] for c in body["tabsData"]["certificates"]["rows"]] == ["u-1_gc-1"]
    # title match works too
    r2 = client.get("/api/common/courses?course=draft", headers=AUTH)
    assert [c["id"] for c in r2.json()["tabsData"]["courses"]["rows"]] == ["gc-3"]


def test_ops_registry_has_coins_and_enrollments():
    keys = {f.key for f in FEATURES_BY_KEY.values()}
    assert {"coin_adjustments", "gurukul_enrollments", "gurukul_certificates"} <= keys


def test_gurukul_certificate_verify_edit_and_reject(client):
    r = client.post(
        "/api/operations/gurukul_certificates/verify",
        json={
            "targetId": "u-1_gc-1",
            "fields": {"studentName": "Ramchandra Singh", "village": "Pimpalgaon"},
            "reason": "KYC matched",
        },
    )
    assert r.status_code == 200
    assert r.json()["certificateStatus"] == "approved"
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/gurukul/certificates/u-1_gc-1/verify" in c[1])
    assert body["studentName"] == "Ramchandra Singh"
    assert body["village"] == "Pimpalgaon"
    assert headers.get("x-audit-reason") == "KYC matched"

    r2 = client.post(
        "/api/operations/gurukul_certificates/edit",
        json={"targetId": "u-1_gc-1", "fields": {"studentName": "Ram Singh"}, "reason": "fix typo"},
    )
    assert r2.status_code == 200
    _m, path, headers, _b = next(c for c in client.calls if c[0] == "PUT" and "/gurukul/certificates/u-1_gc-1" in c[1])
    assert headers.get("x-audit-reason") == "fix typo"

    r3 = client.post(
        "/api/operations/gurukul_certificates/reject",
        json={"targetId": "u-1_gc-1", "reason": "name mismatch"},
    )
    assert r3.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/gurukul/certificates/u-1_gc-1/reject" in c[1])
    assert body["reason"] == "name mismatch"
    assert headers.get("x-audit-reason") == "name mismatch"


def test_gurukul_course_detail_merges_enrollments_and_certificates(client):
    r = client.get("/api/operations/gurukul/course-detail?courseId=gc-1", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["course"]["title"] == "Organic Farming 101"

    summary = body["summary"]
    assert summary["enrolled"] == 2          # enr-1 + enr-3 (mock returns all; gateway filters by course)
    assert summary["completed"] == 1
    assert summary["inProgress"] == 1
    assert summary["pendingVerification"] == 1
    assert summary["noCertificate"] == 1

    users = {u["enrollmentId"]: u for u in body["users"]}
    assert set(users.keys()) == {"enr-1", "enr-3"}
    done = users["enr-1"]
    assert done["learnerName"] == "Ram Singh"
    assert done["certificateStatus"] == "pending_admin"
    assert done["certificateId"] == "CERT-GS-GC1-ABC123"
    assert done["certificateRequestedAt"] == "2026-11-27T06:00:00+00:00"
    started = users["enr-3"]
    assert started["certificateStatus"] == "none"
    assert started["certificateId"] == ""
    # fan-out hit all three upstream views
    paths = [c[1] for c in client.calls if c[0] == "GET"]
    assert "/v1/admin/gurukul/courses" in paths
    assert "/v1/admin/gurukul/enrollments" in paths
    assert "/v1/admin/gurukul/certificates" in paths


def test_gurukul_course_detail_empty_and_errors(client):
    r = client.get("/api/operations/gurukul/course-detail?courseId=gc-3", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["users"] == []
    assert body["summary"]["enrolled"] == 0

    missing = client.get("/api/operations/gurukul/course-detail?courseId=nope", headers=AUTH)
    assert missing.status_code == 404

    blank = client.get("/api/operations/gurukul/course-detail", headers=AUTH)
    assert blank.status_code == 422


def test_government_schemes_kpis_and_tabs(client):
    r = client.get("/api/common/government-schemes", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    k = body["kpis"]
    assert k["schemesListed"] == 2
    assert k["applications30d"] == 2
    assert k["applicationsByStatus"] == {"submitted": 1, "approved": 1, "underReview": 1}
    assert k["assistViews30d"] == 0  # not logged upstream yet
    assert k["topScheme"] == "PM-KISAN"
    tabs = body["tabsData"]
    assert set(tabs.keys()) == {"schemes", "applications"}
    assert tabs["schemes"]["total"] == 2


def test_scheme_application_status_action(client):
    r = client.post(
        "/api/operations/scheme_applications/update_status",
        json={
            "targetId": "u-1/sch-1",
            "fields": {"status": "approved", "remark": "documents verified"},
            "reason": "documents verified",
        },
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/schemes/applications/u-1/sch-1/status" in c[1])
    assert body["status"] == "approved" and body["remark"] == "documents verified"
    assert headers.get("x-audit-reason") == "documents verified"


def test_invite_earn_kpis_and_chains(client):
    r = client.get("/api/common/invite-earn", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    k = body["kpis"]
    assert k["referrals30d"] == 2
    assert k["signups30d"] == 1
    assert k["topReferrer"] == "Ram Singh"
    tabs = body["tabsData"]
    assert set(tabs.keys()) == {"referrals", "chains"}
    chains = {c["rootReferrer"]: c for c in tabs["chains"]["rows"]}
    assert chains["Ram Singh"]["signups"] == 2 and chains["Ram Singh"]["flagged"] is True
    assert chains["Broker Vijay"]["depth"] == 1


def test_referral_flag_and_reverse_actions(client):
    r = client.post(
        "/api/operations/referral_attributions/flag",
        json={"targetId": "u-2", "reason": "self-referral pattern"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/attributions/u-2/flag" in c[1])
    assert body["action"] == "flag" and body["reason"] == "self-referral pattern"

    r2 = client.post(
        "/api/operations/referral_attributions/reverse",
        json={"targetId": "u-2", "reason": "fraud settlement"},
    )
    assert r2.status_code == 200
    _m, path2, _h, body2 = next(c for c in client.calls if c[0] == "POST" and "/attributions/u-2/reverse-reward" in c[1])
    assert body2["reason"] == "fraud settlement"


def test_ops_registry_has_schemes_and_referrals():
    keys = {f.key for f in FEATURES_BY_KEY.values()}
    assert {"scheme_applications", "referral_attributions"} <= keys


def test_my_diary_kpis_and_page_view_audit(client, tmp_path, monkeypatch):
    import app.audit as audit_module

    audit_file = tmp_path / "audit.jsonl"
    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", audit_file)

    r = client.get("/api/common/my-diary", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    k = body["kpis"]
    assert k["entries30d"] == 2
    assert k["activeDiarists"] == 1
    assert k["withPhotos"] == 1
    assert k["avgPerUser"] == 2.0
    # page-view audit entry written (sensitive-content access pattern)
    line = json.loads(audit_file.read_text().strip())
    assert line["module"] == "common/my-diary" and line["action"] == "view"


def test_my_diary_has_photos_filter(client):
    r = client.get("/api/common/my-diary?hasPhotos=true", headers=AUTH)
    rows = r.json()["rows"]
    assert len(rows) == 2 and all(r["photos"] for r in rows)


def test_my_land_records_kpis(client):
    r = client.get("/api/common/my-land-records", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    k = body["kpis"]
    assert k["uploaded"] == 3
    assert k["verified"] == 1
    assert k["pending"] == 1
    assert k["rejected"] == 1
    assert k["avgTurnaroundDays"] == 2.0  # ld-2: 27th -> 29th


def test_land_record_verify_action(client):
    r = client.post(
        "/api/operations/land_record_documents/verify",
        json={"targetId": "listing/ld-1", "fields": {"remark": "matches survey records"}, "reason": "matches survey records"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/land-records/documents/listing/ld-1/verify" in c[1])
    assert body["status"] == "verified" and body["remark"] == "matches survey records"
    assert headers.get("x-audit-reason") == "matches survey records"


def test_ops_registry_has_land_records():
    keys = {f.key for f in FEATURES_BY_KEY.values()}
    assert "land_record_documents" in keys


def test_profit_loss_kpis_and_summaries(client):
    r = client.get("/api/common/profit-loss", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    k = body["kpis"]
    # de-1 is type=activity (excluded); de-3 is expense+30d; the shared diary
    # mock has one income/expense pair within 30d (de-3 expense only here).
    assert k["entries30d"] == 1
    assert k["expense30d"] == 0  # de-3 has no amount field set
    tabs = body["tabsData"]
    assert set(tabs.keys()) == {"entries", "summaries"}
    s = tabs["summaries"]["rows"][0]
    assert s["period"] == "2026-11" and s["expense"] == 0 and s["entries"] == 1


def test_profit_loss_type_filter(client):
    r = client.get("/api/common/profit-loss?entry_type=income", headers=AUTH)
    assert r.json()["total"] == 0  # no income entries in the shared diary mock


def test_ratings_reviews_kpis_and_flagged_first(client):
    r = client.get("/api/common/ratings-reviews", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    k = body["kpis"]
    assert k["reviews30d"] == 2
    assert k["avgRating"] == 3.0
    assert k["oneStarPct"] == 50
    assert k["flaggedOpen"] == 1
    assert k["removed30d"] == 0
    # flagged-first sort: rt-1 (flagged) leads
    assert body["rows"][0]["id"] == "rt-1"


def test_rating_moderation_actions(client):
    r = client.post(
        "/api/operations/ratings_reviews/remove",
        json={"targetId": "rt-2", "reason": "abusive language"},
    )
    assert r.status_code == 200
    r2 = client.post(
        "/api/operations/ratings_reviews/restore",
        json={"targetId": "rt-3", "reason": "appeal accepted"},
    )
    assert r2.status_code == 200
    r3 = client.post(
        "/api/operations/ratings_reviews/clear_flag",
        json={"targetId": "rt-1", "fields": {"note": "reviewed, ok"}, "reason": "reviewed, ok"},
    )
    assert r3.status_code == 200
    _m, path, _h, body3 = next(c for c in client.calls if c[0] == "POST" and "/ratings/rt-1/clear-flag" in c[1])
    assert body3["note"] == "reviewed, ok"


def test_ops_registry_has_ratings():
    keys = {f.key for f in FEATURES_BY_KEY.values()}
    assert "ratings_reviews" in keys


def test_saved_following_kpis_and_tabs(client):
    r = client.get("/api/common/saved-following", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    k = body["kpis"]
    assert k["saves30d"] == 2
    assert k["follows30d"] == 1  # one of the two connection rows is within 30d
    assert k["uniqueSavers"] == 2
    assert k["mostSavedType"] == "product"
    tabs = body["tabsData"]
    assert set(tabs.keys()) == {"saved", "following"}


def test_saved_following_type_filter(client):
    r = client.get("/api/common/saved-following?item_type=course", headers=AUTH)
    rows = r.json()["rows"]
    assert len(rows) == 1 and rows[0]["itemName"] == "Organic Farming 101"


def test_tree_plantation_kpis(client):
    r = client.get("/api/common/tree-plantation", headers=AUTH)
    assert r.status_code == 200
    k = r.json()["kpis"]
    assert k["treesRecorded"] == 70  # 25 + 5 + 40
    assert k["survivalVerified"] == 1
    assert k["verificationRate"] == 33
    assert k["planted30d"] == 2
    assert k["verified30d"] == 1
    assert k["geotaggedPct"] == 67


def test_tree_survival_actions(client):
    r = client.post(
        "/api/operations/tree_plantations/verify",
        json={"targetId": "tp-2", "fields": {"remark": "field visit done"}, "reason": "field visit done"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/plantations/tp-2/survival" in c[1])
    assert body["status"] == "verified" and body["remark"] == "field visit done"
    assert headers.get("x-audit-reason") == "field visit done"

    r2 = client.post(
        "/api/operations/tree_plantations/fail",
        json={"targetId": "tp-2", "fields": {"remark": "cattle damage"}, "reason": "cattle damage"},
    )
    assert r2.status_code == 200
    _m, _p, _h, body2 = next(c for c in client.calls if c[0] == "POST" and "/plantations/tp-2/survival" in c[1] and c[3]["status"] == "failed")
    assert body2["status"] == "failed"


def test_ops_registry_has_tree_plantations():
    keys = {f.key for f in FEATURES_BY_KEY.values()}
    assert "tree_plantations" in keys


def test_climate_persona_filter(client):
    r = client.get("/api/common/climate?personas=farmer", headers=AUTH)
    assert [row["id"] for row in r.json()["rows"]] == ["wl-1", "wl-3"]
    assert r.json()["kpis"]["lookups30d"] == 1  # only wl-1 is within 30d
    # multi-select unions the chosen personas
    r2 = client.get("/api/common/climate?personas=farmer,agriVyapari", headers=AUTH)
    assert len(r2.json()["rows"]) == 3


def test_coins_rewards_persona_filter(client):
    r = client.get("/api/common/coins-rewards?personas=farmer", headers=AUTH)
    body = r.json()
    assert [b["userId"] for b in body["tabsData"]["balances"]["rows"]] == ["u-1"]
    assert [e["id"] for e in body["tabsData"]["ledger"]["rows"]] == ["le-1", "le-2", "le-4"]
    k = body["kpis"]
    assert k["inCirculation"] == 1250
    assert k["earned30d"] == 500
    assert k["spent30d"] == 200
    assert k["adjustments30d"] == 0  # the admin adjustment belongs to u-2 (broker)


def test_courses_persona_filter(client):
    r = client.get("/api/common/courses?personas=farmer", headers=AUTH)
    body = r.json()
    assert body["tabsData"]["courses"]["rows"] == []  # instructor u-2 is a broker
    assert [e["id"] for e in body["tabsData"]["enrollments"]["rows"]] == ["enr-1", "enr-3"]


def test_scheme_applications_persona_filter(client):
    r = client.get("/api/common/government-schemes?personas=farmer", headers=AUTH)
    body = r.json()
    assert body["tabsData"]["schemes"]["total"] == 2  # catalog is platform content, unfiltered
    assert [a["userId"] for a in body["tabsData"]["applications"]["rows"]] == ["u-1", "u-1"]


def test_invite_earn_persona_filter(client):
    r = client.get("/api/common/invite-earn?personas=agriVyapari", headers=AUTH)
    body = r.json()
    assert [row["id"] for row in body["rows"]] == ["ra-2"]
    chains = body["tabsData"]["chains"]["rows"]
    assert [c["rootReferrer"] for c in chains] == ["Broker Vijay"]


def test_my_diary_persona_filter(client):
    r = client.get("/api/common/my-diary?personas=agriVyapari", headers=AUTH)
    assert [row["id"] for row in r.json()["rows"]] == ["de-3"]


def test_land_records_persona_filter(client):
    r = client.get("/api/common/my-land-records?personas=farmer", headers=AUTH)
    assert [row["id"] for row in r.json()["rows"]] == ["ld-1"]
    assert r.json()["kpis"]["uploaded"] == 1


def test_profit_loss_persona_filter(client):
    r = client.get("/api/common/profit-loss?personas=farmer", headers=AUTH)
    assert [row["id"] for row in r.json()["rows"]] == ["de-2"]


def test_ratings_persona_filter_is_reviewer_side(client):
    r = client.get("/api/common/ratings-reviews?personas=agriVyapari", headers=AUTH)
    assert [row["id"] for row in r.json()["rows"]] == ["rt-2"]


def test_saved_following_persona_filter(client):
    r = client.get("/api/common/saved-following?personas=farmer", headers=AUTH)
    body = r.json()
    assert [row["id"] for row in body["tabsData"]["saved"]["rows"]] == ["sv-1", "sv-3"]
    assert body["tabsData"]["following"]["rows"] == []  # both followers are brokers


def test_tree_plantation_persona_filter(client):
    r = client.get("/api/common/tree-plantation?personas=agriVyapari", headers=AUTH)
    assert [row["id"] for row in r.json()["rows"]] == ["tp-2"]


def test_ai_crop_scanner_persona_filter(client):
    r = client.get("/api/common/ai-crop-scanner?personas=farmer", headers=AUTH)
    # the summary mock marks every user FARMER, so both scans match
    assert len(r.json()["rows"]) == 2
    r2 = client.get("/api/common/ai-crop-scanner?personas=transporter", headers=AUTH)
    assert r2.json()["rows"] == []


def test_agri_market_persona_filter_drops_unattributed_rows(client):
    r = client.get("/api/common/agri-market?personas=farmer", headers=AUTH)
    body = r.json()
    # mock products carry no seller attribution -> excluded under a persona filter
    assert body["tabsData"]["products"]["rows"] == []
    # upstream analytics KPIs stay platform-wide
    assert body["kpis"]["gmv30d"] == 125000
