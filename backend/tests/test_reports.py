"""Module 06 — Reports & Exports engine tests.

The engine self-fetches through the gateway's own view endpoints; tests
replace the HTTP client factory with an ASGI transport bound to the same
app so internal calls hit the mocked upstream.
"""

import json

import httpx
import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app
from app.routers import reports as reports_module
from app.routers.reports import _run_job

AUTH = {"Authorization": "Bearer at-1"}


@pytest.fixture()
def reports_client(client, monkeypatch):
    app = create_app()
    mock = httpx.AsyncClient(transport=httpx.MockTransport(_mock_from_conftest()), base_url="http://upstream")

    def factory(timeout: float):
        c = AsyncClient(transport=ASGITransport(app=app), base_url="http://test")
        app.state.http = mock
        return c

    monkeypatch.setattr(reports_module, "_make_client", factory)
    from fastapi.testclient import TestClient

    with TestClient(app) as c:
        app.state.http = mock
        yield c


def _mock_from_conftest():
    from tests.conftest import mock_handler

    return mock_handler


def test_sources_tree_mirrors_navbar(reports_client):
    r = reports_client.get("/api/reports/sources", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    groups = {s["group"] for s in body["sources"]}
    assert {"Modules", "Personas", "Common Features", "Operations"} <= groups
    keys = {s["key"] for s in body["sources"]}
    assert "users" in keys and "common/agri-market" in keys and "farmer/produce" in keys
    market = next(s for s in body["sources"] if s["key"] == "common/agri-market")
    assert {t["key"] for t in market["tabs"]} == {"products", "orders"}
    assert len(body["prebuilt"]) == 6


def test_preview_rows_and_count(reports_client):
    r = reports_client.post(
        "/api/reports/preview",
        headers=AUTH,
        json={"sourceKey": "common/agri-market", "tab": "products"},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 4  # marketplace products mock (3 AMS + 1 vyapari)
    assert len(body["rows"]) == 4
    assert "title" in body["columns"]


def test_preview_date_filter(reports_client):
    from datetime import date, timedelta
    today = date.today().isoformat()
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    r = reports_client.post(
        "/api/reports/preview",
        headers=AUTH,
        json={"sourceKey": "users", "dateFrom": today, "dateTo": today},
    )
    assert r.status_code == 200
    assert r.json()["total"] == 1  # only u-1 was created today (u-2 yesterday)


def test_preview_prebuilt_registrations_grouping(reports_client):
    r = reports_client.post(
        "/api/reports/preview",
        headers=AUTH,
        json={"prebuilt": "registrations-by-persona"},
    )
    assert r.status_code == 200
    rows = r.json()["rows"]
    by_persona = {row["primaryProfile"]: row["count"] for row in rows}
    assert by_persona == {"farmer": 1, "broker": 1}


def test_job_lifecycle_and_download(reports_client, tmp_path, monkeypatch):
    import app.audit as audit_module

    audit_file = tmp_path / "audit.jsonl"
    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", audit_file)

    r = reports_client.post(
        "/api/reports/jobs",
        headers=AUTH,
        json={
            "sourceKey": "common/agri-market", "tab": "orders", "format": "csv",
            "reason": "monthly ops report", "columns": ["id", "buyerName", "amount"],
        },
    )
    assert r.status_code == 201
    job = r.json()["job"]
    assert job["status"] == "queued"

    # run the worker synchronously (the endpoint schedules it as a task)
    import asyncio

    asyncio.run(_run_job(job["id"]))

    r2 = reports_client.get("/api/reports/jobs", headers=AUTH)
    saved = next(j for j in r2.json()["jobs"] if j["id"] == job["id"])
    assert saved["status"] == "ready"
    assert saved["rowCount"] == 0  # orders mock list is empty

    r3 = reports_client.get(f"/api/reports/jobs/{job['id']}/download", headers=AUTH)
    assert r3.status_code == 200
    assert "id,buyerName,amount" in r3.text  # header from the picked columns

    line = json.loads(audit_file.read_text().strip())
    assert line["module"] == "reports" and "monthly ops report" in line["reason"]

    r4 = reports_client.delete(f"/api/reports/jobs/{job['id']}", headers=AUTH)
    assert r4.status_code == 204


def test_preview_count_matches_export(reports_client):
    preview = reports_client.post(
        "/api/reports/preview",
        headers=AUTH,
        json={"sourceKey": "common/agri-market", "tab": "products"},
    ).json()
    job = reports_client.post(
        "/api/reports/jobs",
        headers=AUTH,
        json={"sourceKey": "common/agri-market", "tab": "products", "format": "json",
              "reason": "count parity check"},
    ).json()["job"]
    import asyncio

    asyncio.run(_run_job(job["id"]))
    saved = next(j for j in reports_client.get("/api/reports/jobs", headers=AUTH).json()["jobs"]
                 if j["id"] == job["id"])
    assert saved["rowCount"] == preview["total"]

    data = reports_client.get(f"/api/reports/jobs/{job['id']}/download", headers=AUTH).json()
    assert len(data) == preview["total"]
    reports_client.delete(f"/api/reports/jobs/{job['id']}", headers=AUTH)
