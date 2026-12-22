AUTH = {"Authorization": "Bearer at-1"}


def test_activity_feed_forwards_to_upstream(client):
    r = client.get("/api/notifications/activity?limit=25", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1
    row = body["data"][0]
    assert row["personaLabel"] == "Farmer"
    assert row["link"] == "/ops/lots"
    forwarded = [c for c in client.calls if c[1] == "/v1/admin/activity/feed"]
    assert forwarded and forwarded[-1][2].get("authorization") == "Bearer at-1"


def test_activity_feed_rejects_missing_token(client):
    r = client.get("/api/notifications/activity")
    assert r.status_code in (401, 403)
