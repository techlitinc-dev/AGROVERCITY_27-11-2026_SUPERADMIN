"""Operations engine tests — mocked upstream verifies proxying, validation and audit."""

import json


def test_catalog_lists_features(client):
    r = client.get("/api/operations/catalog")
    assert r.status_code == 200
    keys = {f["key"] for f in r.json()["features"]}
    assert "approvals" in keys
    assert "marketplace_products" in keys
    approvals = next(f for f in r.json()["features"] if f["key"] == "approvals")
    assert {a["key"] for a in approvals["actions"]} == {"approve", "reject"}
    assert approvals["columns"] and approvals["filters"]


def test_rows_unknown_feature_404(client):
    assert client.get("/api/operations/nope/rows").status_code == 404


def test_action_proxies_put_with_coerced_fields(client, tmp_path, monkeypatch):
    import app.audit as audit_module

    audit_file = tmp_path / "audit.jsonl"
    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", audit_file)

    r = client.post(
        "/api/operations/marketplace_products/update",
        json={"targetId": "p-1", "fields": {"mrp": "99.5", "stock": "12", "title": "Tomato"}},
    )
    assert r.status_code == 200
    method, path, _headers, body = next(c for c in client.calls if c[0] == "PUT" and "/products/p-1" in c[1])
    assert body["mrp"] == 99.5 and body["stock"] == 12 and body["title"] == "Tomato"
    line = json.loads(audit_file.read_text().strip())
    assert line["module"] == "ops/marketplace_products" and line["target"] == "p-1"


def test_action_required_field_missing_422(client):
    r = client.post("/api/operations/mandi_rates/create", json={"fields": {"crop": "Wheat"}})
    assert r.status_code == 422


def test_action_reason_flows_to_body_and_audit(client, tmp_path, monkeypatch):
    import app.audit as audit_module

    audit_file = tmp_path / "audit.jsonl"
    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", audit_file)

    r = client.post(
        "/api/operations/approvals/reject",
        json={"targetId": "a-9", "reason": "docs unreadable"},
    )
    assert r.status_code == 200
    _m, path, _h, body = next(c for c in client.calls if c[0] == "POST" and "/approvals/a-9/reject" in c[1])
    assert body["reason"] == "docs unreadable"
    assert json.loads(audit_file.read_text().strip())["reason"] == "docs unreadable"


def test_action_body_constants_and_boolean_coercion(client):
    r = client.post(
        "/api/operations/courses_queue/review_approve",
        json={"targetId": "c-1"},
    )
    assert r.status_code == 200
    _m, _p, _h, body = next(c for c in client.calls if "/courses/c-1/review" in c[1])
    # Upstream /v1/admin/courses/{id}/review accepts only publish|reject.
    assert body["action"] == "publish"

    r2 = client.post(
        "/api/operations/courses_queue/feature",
        json={"targetId": "c-1", "fields": {"isFeatured": "true"}},
    )
    assert r2.status_code == 200
    _m, _p, _h, body2 = next(c for c in client.calls if "/courses/c-1/feature" in c[1])
    assert body2["isFeatured"] is True


def test_delete_action_no_body(client):
    r = client.post("/api/operations/news/delete", json={"targetId": "n-1", "reason": "spam"})
    assert r.status_code == 200
    method, path, _h, body = next(c for c in client.calls if c[0] == "DELETE")
    assert "/news/n-1" in path and body == {}


def test_action_requires_target_when_path_has_id(client):
    assert client.post("/api/operations/ads/approve", json={}).status_code == 422


def test_action_unknown_action_404(client):
    assert client.post("/api/operations/ads/selfdestruct", json={"targetId": "x"}).status_code == 404


def test_rows_upstream_404_passes_through(client):
    # D10: upstream 4xx keep their status — the mock returns 404 for the
    # undefined soil-tests list path (previously mis-mapped to 502).
    assert client.get("/api/operations/soil_tests/rows").status_code == 404


def test_creatable_action_omits_target(client):
    r = client.post(
        "/api/operations/news/create",
        json={"fields": {"title": "Monsoon advisory", "status": "published"}},
    )
    assert r.status_code == 200
    _m, path, _h, body = next(c for c in client.calls if c[0] == "POST" and "/content/news" in c[1])
    assert "{id}" not in path and body["title"] == "Monsoon advisory"
