import json

from app.config import ADMIN_AUDIT_FILE
from tests.conftest import CALLS

AUTH = {"Authorization": "Bearer at-1"}


def _local_audit_actions():
    if not ADMIN_AUDIT_FILE.exists():
        return []
    with ADMIN_AUDIT_FILE.open(encoding="utf-8") as fh:
        return [json.loads(line)["action"] for line in fh if line.strip()]


def test_farmer_chat_rooms_labels_and_kpis(client):
    r = client.get("/api/chat/rooms?onlyFarmers=true", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1
    assert body["kpis"] == {"totalChats": 1, "activeChats": 1, "sealedChats": 0, "messagesTotal": 2}
    room = body["rows"][0]
    assert room["kindLabel"] == "Direct inquiry"
    assert room["farmerParty"]["personaLabel"] == "Farmer"
    assert room["otherParty"]["personaLabel"] == "Agri Vyapari"
    assert body["personaOptions"] == [{"value": "broker", "label": "Agri Vyapari"}]

    all_rooms = client.get("/api/chat/rooms", headers=AUTH).json()
    assert all_rooms["total"] == 2


def test_chat_thread_view_and_export_audited(client):
    before = _local_audit_actions()
    r = client.get("/api/chat/rooms/dm_u-vyapari-1_u-1/messages", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 2
    assert body["room"]["otherParty"]["personaLabel"] == "Agri Vyapari"
    assert body["data"][1]["sender"]["personaLabel"] == "Agri Vyapari"

    exp = client.get("/api/chat/rooms/dm_u-vyapari-1_u-1/messages?export=true&reason=dispute+evidence", headers=AUTH)
    assert exp.status_code == 200
    after = _local_audit_actions()[len(before):]
    assert "CHAT_THREAD_VIEWED" in after
    assert "CHAT_THREAD_EXPORTED" in after


def test_chat_moderation_seal_and_mute(client):
    r = client.post("/api/chat/rooms/dm_u-vyapari-1_u-1/seal", json={"sealed": True, "reason": "ab"}, headers=AUTH)
    assert r.status_code == 422

    before = _local_audit_actions()
    r = client.post("/api/chat/rooms/dm_u-vyapari-1_u-1/seal", json={"sealed": True, "reason": "dispute review"}, headers=AUTH)
    assert r.status_code == 200
    assert r.json()["sealed"] is True

    m = client.post("/api/chat/users/u-1/mute", json={"hours": 24, "reason": "abusive language"}, headers=AUTH)
    assert m.status_code == 200
    assert m.json()["chatMutedUntil"]

    u = client.post("/api/chat/users/u-1/unmute", json={"reason": "review complete"}, headers=AUTH)
    assert u.status_code == 200
    assert u.json()["chatMutedUntil"] is None

    after = _local_audit_actions()[len(before):]
    assert after == ["CHAT_ROOM_SEALED", "CHAT_USER_MUTED", "CHAT_USER_UNMUTED"]
    forwarded = [c for c in CALLS if c[1].startswith("/v1/admin/chat/") and c[0] == "POST"]
    assert all(c[2].get("x-audit-reason") for c in forwarded)
