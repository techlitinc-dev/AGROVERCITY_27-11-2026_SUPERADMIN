"""Persona activity alerts — read-only proxy to the upstream admin activity feed.

Routine 20s UI polls are intentionally NOT written to the audit trail; only
the resulting moderation/export actions on each target record are audited.
"""

import httpx
from fastapi import APIRouter, HTTPException, Query, Request

from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


@router.get("/activity")
async def activity_feed(request: Request, limit: int = Query(80, ge=1, le=200)):
    client = get_http(request)
    try:
        resp = await client.get(
            "/v1/admin/activity/feed",
            params={"limit": limit},
            headers=pass_through_headers(request),
        )
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="upstream timed out")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"upstream unreachable ({exc.__class__.__name__})")
    if resp.status_code == 401:
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    if resp.status_code >= 400:
        detail = "Failed to load activity feed"
        try:
            err = resp.json().get("error") or resp.json().get("detail") or {}
            if isinstance(err, dict):
                detail = err.get("message") or detail
            elif isinstance(err, str):
                detail = err
        except Exception:
            pass
        raise HTTPException(status_code=502 if resp.status_code >= 500 else resp.status_code, detail=str(detail)[:300])
    return resp.json()
