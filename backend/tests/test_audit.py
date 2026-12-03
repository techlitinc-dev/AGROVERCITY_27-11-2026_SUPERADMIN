"""Module 07 — Audit Log tests: merge, filters, KPIs, export-of-exports."""

import json
from datetime import datetime, timedelta, timezone

AUTH = {"Authorization": "Bearer at-1"}


def _seed_audit(tmp_path, monkeypatch):
    import app.audit as audit_module

    audit_file = tmp_path / "audit.jsonl"
    now = datetime.now(timezone.utc)
    rows = [
        {"ts": now.isoformat(timespec="seconds"), "operator": "superadmin", "module": "ops/ads",
         "target": "ad-1", "action": "POST /v1/admin/ads/ad-1/pause", "reason": "policy", "ip": "1.2.3.4"},
        {"ts": (now - timedelta(days=2)).isoformat(timespec="seconds"), "operator": "superadmin", "module": "reports",
         "target": "common/coins-rewards", "action": "export_csv", "reason": "monthly report", "ip": "1.2.3.4"},
        {"ts": (now - timedelta(days=10)).isoformat(timespec="seconds"), "operator": "superadmin", "module": "ops/ads",
         "target": "ad-2", "action": "attempted POST /v1/admin/ads/ad-2/pause", "reason": "upstream returned 409", "ip": "1.2.3.4"},
    ]
    audit_file.write_text("\n".join(json.dumps(r) for r in rows) + "\n")
    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", audit_file)
    return rows


def test_entries_merge_local_and_upstream(client, tmp_path, monkeypatch):
    _seed_audit(tmp_path, monkeypatch)
    r = client.get("/api/audit/entries", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    sources = {e["source"] for e in body["entries"]}
    assert "console" in sources and "platform" in sources
    # newest first: today's console entry leads
    assert body["entries"][0]["module"] == "ops/ads"


def test_entries_filters_and_attempted_status(client, tmp_path, monkeypatch):
    _seed_audit(tmp_path, monkeypatch)
    r = client.get("/api/audit/entries?module=reports", headers=AUTH)
    assert all(e["module"] == "reports" for e in r.json()["entries"])

    r2 = client.get("/api/audit/entries?action=attempted", headers=AUTH)
    entries = r2.json()["entries"]
    assert len(entries) == 1 and entries[0]["status"] == "attempted"


def test_kpis(client, tmp_path, monkeypatch):
    _seed_audit(tmp_path, monkeypatch)
    r = client.get("/api/audit/kpis", headers=AUTH)
    k = r.json()["kpis"]
    assert k["actions24h"] == 1
    assert k["actions30d"] == 5  # 3 local + 2 upstream
    assert k["attempted"] == 1
    assert k["exports30d"] == 1
    assert k["byModule"].get("ops/ads") == 2
    assert k["byModule"].get("equipment") == 1
    assert "superadmin" in k["byOperator"]


def test_export_of_exports_is_audited(client, tmp_path, monkeypatch):
    import app.audit as audit_module

    seeded = _seed_audit(tmp_path, monkeypatch)
    # point the EXPORT audit write at a second file so we can isolate it
    export_audit = tmp_path / "export-audit.jsonl"
    original = audit_module.record

    def spy(**kwargs):
        export_audit.write_text(json.dumps(kwargs) + "\n")
        return original(**kwargs)

    monkeypatch.setattr(audit_module, "record", spy)
    r = client.get("/api/audit/export?format=csv&reason=compliance review&module=ops", headers=AUTH)
    assert r.status_code == 200
    header = r.text.splitlines()[0]
    assert header == "ts,source,operator,module,action,target,status,reason,ip"
    assert "ops/ads" in r.text
    line = json.loads(export_audit.read_text().strip())
    assert line["module"] == "audit" and "compliance review" in line["reason"]
    assert "rows=" in line["reason"]


def test_no_mutation_routes_exist(client):
    for method, path in [("PUT", "/api/audit/entries"), ("DELETE", "/api/audit/entries"),
                         ("POST", "/api/audit/entries"), ("DELETE", "/api/audit/entries/x")]:
        r = client.request(method, path, headers=AUTH)
        assert r.status_code in (404, 405), f"{method} {path} should not exist"


def test_failed_login_writes_attempted_entry(client, tmp_path, monkeypatch):
    import app.audit as audit_module

    audit_file = tmp_path / "audit.jsonl"
    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", audit_file)
    r = client.post("/api/auth/login-email", json={"email": "admin@gmail.com", "password": "wrong-password"})
    assert r.status_code == 401
    line = json.loads(audit_file.read_text().strip())
    assert line["module"] == "auth" and line["action"] == "attempted login"


def test_rejected_action_writes_attempted_entry(client, tmp_path, monkeypatch):
    import app.audit as audit_module

    audit_file = tmp_path / "audit.jsonl"
    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", audit_file)
    r = client.post("/api/operations/ads_campaigns/approve", json={"targetId": "ghost-ad", "reason": "probe"})
    assert r.status_code == 404  # D10: upstream 404 keeps its status (was mapped to 502)
    line = json.loads(audit_file.read_text().strip())
    assert line["module"] == "ops/ads_campaigns"
    assert line["action"].startswith("attempted")
    assert "ad not found" in line["reason"]
