import json
"""Module 04.02 — Agri Vyapari gateway tests (mocked upstream)."""

from app.routers.operations import FEATURES_BY_KEY


AUTH = {"Authorization": "Bearer at-1"}


def test_overview_kpis(client):
    r = client.get("/api/personas/agri-vyapari/overview", headers=AUTH)
    assert r.status_code == 200
    k = r.json()["kpis"]
    assert k["totalVyaparis"] == 1  # u-2 broker from the users mock
    assert k["requirements30d"] == 2  # req-1 (11-29) and req-3 (11-20) within 30d
    assert k["searches30d"] == 3
    assert k["connections30d"] == 1  # only f-1 (11-25) within 30d


def test_find_produce_view_kpis(client):
    r = client.get("/api/personas/agri-vyapari/find-produce", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["searches30d"] == 3
    assert body["kpis"]["uniqueSearchers"] == 2
    assert body["kpis"]["topCrop"] == "Cotton"
    assert body["kpis"]["zeroResult"] == 1
    assert len(body["rows"]) == 3


def test_find_produce_detail_enrichment_and_filters(client, monkeypatch):
    import httpx
    import tests.conftest as conftest
    from app.main import create_app
    from fastapi.testclient import TestClient

    original = conftest.mock_handler

    def with_cotton_lot(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/v1/admin/lots":
            return httpx.Response(200, json={"data": [
                {"id": "lot-c1", "crop": "Cotton", "farmerId": "u-1", "variety": "Shankar", "grade": "A", "quantityQuintals": 20, "expectedRate": 1800, "location": "Nashik, MH", "photos": ["https://example.com/c.jpg"], "status": "open"},
                {"id": "lot-c2", "crop": "Cotton", "farmerId": "u-broker", "quantityQuintals": 50, "expectedRate": 1700, "location": "GJ", "status": "open"},
            ], "total": 2})
        return original(request)

    app = create_app()
    mock = httpx.AsyncClient(transport=httpx.MockTransport(with_cotton_lot), base_url="http://upstream")
    with TestClient(app) as c:
        app.state.http = mock
        r = c.get("/api/personas/agri-vyapari/find-produce", headers=AUTH)
        assert r.status_code == 200
        body = r.json()
        s1 = next(row for row in body["rows"] if row["id"] == "s-1")
        assert s1["_user"]["id"] == "u-broker"
        assert s1["cropLabel"] == "Cotton"
        assert s1["qtyLabel"] == "10 q"
        assert s1["priceRangeLabel"] == "Any price"
        # Own lot (lot-c2) excluded; lot-c1 matches crop + state + qty
        assert s1["currentMatchCount"] == 1
        assert s1["matchedLots"][0]["id"] == "lot-c1"
        assert s1["matchedLots"][0]["variety"] == "Shankar"

        s2 = next(row for row in body["rows"] if row["id"] == "s-2")
        assert s2["cropLabel"] == "Maize"

        assert c.get("/api/personas/agri-vyapari/find-produce?crop=Cotton", headers=AUTH).json()["total"] == 2
        assert c.get("/api/personas/agri-vyapari/find-produce?state=GJ", headers=AUTH).json()["total"] == 1
        assert c.get("/api/personas/agri-vyapari/find-produce?date_from=2026-11-29&date_to=2026-11-30", headers=AUTH).json()["total"] == 1
        assert c.get("/api/personas/agri-vyapari/find-produce?zeroResult=true", headers=AUTH).json()["total"] == 1
        assert {o["value"] for o in body["stateOptions"]} == {"MH", "GJ"}


def test_requirements_view_status_buckets(client):
    r = client.get("/api/personas/agri-vyapari/requirements", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["open"] == 1
    assert body["kpis"]["fulfilled"] == 1
    assert body["kpis"]["expired"] == 1  # rejected counts in the expired/rejected bucket
    assert body["total"] == 3


def test_connections_view_kpis(client):
    r = client.get("/api/personas/agri-vyapari/connections", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["total"] == 2
    assert body["kpis"]["new30d"] == 1
    assert body["kpis"]["byPersona"] == {"farmer": 1, "transporter": 1}
    assert body["kpis"]["mostConnected"] == "Vijay Vyapari"


def test_mandi_prices_view(client):
    r = client.get("/api/personas/agri-vyapari/mandi-prices", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["kpis"]["cropsTracked"] == 1
    assert body["kpis"]["mandisCovered"] == 2
    assert body["kpis"]["updates7d"] == 2
    assert body["kpis"]["mover"] == "Cotton"
    assert body["kpis"]["moverPct"] == 10.0


def test_ops_registry_has_vyapari_features():
    keys = {f.key for f in FEATURES_BY_KEY.values()}
    assert {"vyapari_requirements", "vyapari_searches", "vyapari_connections"} <= keys


def test_catalog_exposes_id_template_and_audit_header(client):
    r = client.get("/api/operations/catalog")
    conn = next(f for f in r.json()["features"] if f["key"] == "vyapari_connections")
    assert conn["idTemplate"] == "{followerId}/{id}"
    reqs = next(f for f in r.json()["features"] if f["key"] == "vyapari_requirements")
    reject = next(a for a in reqs["actions"] if a["key"] == "reject")
    assert reject["auditHeader"] is True


def test_reject_action_sends_reason_header_and_body(client, tmp_path, monkeypatch):
    import app.audit as audit_module

    audit_file = tmp_path / "audit.jsonl"
    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", audit_file)

    r = client.post(
        "/api/operations/vyapari_requirements/reject",
        json={"targetId": "req-1", "reason": "price unrealistic"},
    )
    assert r.status_code == 200
    _m, path, headers, body = next(c for c in client.calls if c[0] == "POST" and "/requirements/req-1/reject" in c[1])
    assert body["reason"] == "price unrealistic"
    assert headers.get("x-audit-reason") == "price unrealistic"
    assert json.loads(audit_file.read_text().strip())["module"] == "ops/vyapari_requirements"


def test_connection_delete_uses_composite_id(client):
    r = client.post(
        "/api/operations/vyapari_connections/delete",
        json={"targetId": "u-broker/f-1", "reason": "invalid link"},
    )
    assert r.status_code == 200
    _m, path, headers, _body = next(c for c in client.calls if c[0] == "DELETE" and "/connections/" in c[1])
    assert path.endswith("/v1/admin/vyapari/connections/u-broker/f-1")
    assert headers.get("x-audit-reason") == "invalid link"


