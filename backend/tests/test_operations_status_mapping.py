"""D10 — gateway preserves upstream 4xx instead of mapping everything to 502.

Rows and action endpoints are exercised against a scripted upstream:
client errors keep status+message, 401 keeps the session-expired contract,
timeouts are 504, transport failures and malformed bodies are 502, and
normal 2xx passes through.
"""

import httpx
import pytest


def _use_upstream(client, handler):
    client.app.state.http = httpx.AsyncClient(
        transport=httpx.MockTransport(handler), base_url="http://upstream"
    )


def _status_handler(status: int, message: str = "upstream says no"):
    def handler(request: httpx.Request) -> httpx.Response:
        if status == 200:
            return httpx.Response(200, json={"data": [{"id": "a-1"}], "total": 1})
        return httpx.Response(
            status, json={"error": {"code": f"E{status}", "message": message, "fieldErrors": {}}}
        )

    return handler


@pytest.mark.parametrize("status", [400, 403, 404, 409, 422])
def test_rows_preserves_upstream_4xx(client, status):
    _use_upstream(client, _status_handler(status))
    r = client.get("/api/operations/approvals/rows")
    assert r.status_code == status
    assert "upstream says no" in r.json()["detail"]


def test_rows_401_keeps_session_expired_contract(client):
    _use_upstream(client, _status_handler(401))
    r = client.get("/api/operations/approvals/rows")
    assert r.status_code == 401
    assert "Session expired" in r.json()["detail"]


def test_rows_upstream_5xx_becomes_502(client):
    _use_upstream(client, _status_handler(500))
    r = client.get("/api/operations/approvals/rows")
    assert r.status_code == 502


def test_rows_upstream_timeout_is_504(client):
    def handler(request):
        raise httpx.ReadTimeout("slow upstream")

    _use_upstream(client, handler)
    r = client.get("/api/operations/approvals/rows")
    assert r.status_code == 504


def test_rows_connection_failure_is_502(client):
    def handler(request):
        raise httpx.ConnectError("connection refused")

    _use_upstream(client, handler)
    r = client.get("/api/operations/approvals/rows")
    assert r.status_code == 502
    assert "ConnectError" in r.json()["detail"]
    assert "connection refused" not in r.json()["detail"]  # no internals leaked


def test_rows_malformed_upstream_body_is_502(client):
    def handler(request):
        return httpx.Response(200, content=b"<html>not json</html>")

    _use_upstream(client, handler)
    r = client.get("/api/operations/approvals/rows")
    assert r.status_code == 502
    assert "malformed" in r.json()["detail"]


def test_rows_normal_2xx_passes_through(client):
    _use_upstream(client, _status_handler(200))
    r = client.get("/api/operations/approvals/rows")
    assert r.status_code == 200
    assert r.json()["total"] == 1


@pytest.mark.parametrize("status", [400, 404, 409, 422])
def test_action_preserves_upstream_4xx(client, tmp_path, monkeypatch, status):
    import app.audit as audit_module

    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", tmp_path / "audit.jsonl")
    _use_upstream(client, _status_handler(status, message="cannot do that"))
    r = client.post(
        "/api/operations/approvals/reject",
        json={"targetId": "a-9", "reason": "qa"},
    )
    assert r.status_code == status
    assert "cannot do that" in r.json()["detail"]


def test_action_401_keeps_session_expired_contract(client, tmp_path, monkeypatch):
    import app.audit as audit_module

    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", tmp_path / "audit.jsonl")
    _use_upstream(client, _status_handler(401))
    r = client.post("/api/operations/approvals/reject", json={"targetId": "a-9", "reason": "qa"})
    assert r.status_code == 401


def test_action_timeout_is_504(client, tmp_path, monkeypatch):
    import app.audit as audit_module

    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", tmp_path / "audit.jsonl")

    def handler(request):
        raise httpx.ReadTimeout("slow")

    _use_upstream(client, handler)
    r = client.post("/api/operations/approvals/reject", json={"targetId": "a-9", "reason": "qa"})
    assert r.status_code == 504


def test_action_failed_attempt_still_audited_with_original_status(client, tmp_path, monkeypatch):
    import json

    import app.audit as audit_module

    audit_file = tmp_path / "audit.jsonl"
    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", audit_file)
    _use_upstream(client, _status_handler(409, message="already resolved"))
    r = client.post("/api/operations/approvals/reject", json={"targetId": "a-9", "reason": "qa"})
    assert r.status_code == 409
    line = json.loads(audit_file.read_text().strip())
    assert "already resolved" in line["reason"]


def test_action_normal_2xx_passes_through(client, tmp_path, monkeypatch):
    import app.audit as audit_module

    monkeypatch.setattr(audit_module, "ADMIN_AUDIT_FILE", tmp_path / "audit.jsonl")
    _use_upstream(client, _status_handler(200))
    r = client.post("/api/operations/approvals/reject", json={"targetId": "a-9", "reason": "qa"})
    assert r.status_code == 200
