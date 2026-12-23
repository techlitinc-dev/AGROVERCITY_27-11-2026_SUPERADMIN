"""Peer-to-peer chat logs & moderation (Farmer Chats + User Detail → Chats).

Read-only thread inspection + admin seal/unseal + user chat mute/unmute.
Every view, export, and moderation action is recorded in both the upstream
audit_logs and the gateway's local audit trail.
"""
import asyncio

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app import audit
from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api/chat", tags=["chat"])

PERSONA_LABELS = {
    "farmer": "Farmer",
    "broker": "Agri Vyapari",
    "agrivyapari": "Agri Vyapari",
    "vyapari": "Agri Vyapari",
    "transport": "Transporter",
    "transporter": "Transporter",
    "equipmentrental": "Equipment Owner",
    "equipmentowner": "Equipment Owner",
    "equipment_owner": "Equipment Owner",
    "agrimarketseller": "Agri Market Seller",
    "seller": "Agri Market Seller",
    "farmlandlord": "Farm Landlord",
    "instructor": "Gurukul Instructor",
    "gurukulinstructor": "Gurukul Instructor",
    "dairymanager": "Milk Vendor",
    "milkseller": "Milk Vendor",
    "milkvendor": "Milk Vendor",
    "womenhub": "Women Hub",
}

KIND_LABELS = {
    "direct": "Direct inquiry",
    "offer": "Price offer",
    "purchase": "Produce deal",
    "transport": "Transport trip",
    "batch": "Course batch",
}


def _persona_label(raw: str) -> str:
    if not raw:
        return "Unknown"
    return PERSONA_LABELS.get(raw.lower(), raw.replace("_", " ").title())


def _label_party(party) -> None:
    if isinstance(party, dict):
        party["personaLabel"] = _persona_label(str(party.get("persona") or ""))


def _label_room(room: dict) -> None:
    _label_party(room.get("farmerParty"))
    _label_party(room.get("otherParty"))
    kind = str(room.get("kind") or "direct")
    room["kindLabel"] = KIND_LABELS.get(kind, kind.replace("_", " ").title())
    is_muted = False
    for key in ("farmerParty", "otherParty"):
        p = room.get(key)
        if isinstance(p, dict) and p.get("chatMutedUntil"):
            is_muted = True
    room["hasMutedParty"] = is_muted


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


async def _call(request: Request, method: str, path: str, *, params=None, json_body=None, reason: str = ""):
    client = get_http(request)
    headers = pass_through_headers(request)
    if reason:
        headers["X-Audit-Reason"] = reason
    try:
        resp = await client.request(method, path, headers=headers, params=params, json=json_body)
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="upstream timed out")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"upstream unreachable ({exc.__class__.__name__})")
    if resp.status_code == 401:
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    if resp.status_code >= 400:
        detail = f"upstream returned {resp.status_code}"
        try:
            err = resp.json().get("error") or resp.json().get("detail") or {}
            if isinstance(err, dict):
                detail = err.get("message") or detail
            elif isinstance(err, str):
                detail = err
        except Exception:
            pass
        status = resp.status_code if resp.status_code < 500 else 502
        raise HTTPException(status_code=status, detail=str(detail)[:300])
    return resp.json()


@router.get("/rooms")
async def list_chat_rooms(
    request: Request,
    userId: str = "",
    onlyFarmers: bool = False,
    persona: str = "",
    partyPersona: str = "",
    kind: str = "",
    sealed: str = "",
    search: str = "",
    page: int = 1,
    pageSize: int = 20,
):
    params: dict = {"page": page, "pageSize": min(pageSize, 100), "onlyFarmers": str(onlyFarmers).lower()}
    if userId:
        params["userId"] = userId
    if persona:
        params["persona"] = persona
    if partyPersona:
        params["partyPersona"] = partyPersona
    if kind:
        params["kind"] = kind
    if sealed in ("true", "false"):
        params["sealed"] = sealed
    if search:
        params["search"] = search

    if partyPersona:
        kpi_params = {
            "page": 1,
            "pageSize": 100,
            "onlyFarmers": "false",
            "partyPersona": partyPersona,
        }
    elif onlyFarmers:
        kpi_params = {"page": 1, "pageSize": 100, "onlyFarmers": "true"}
    else:
        kpi_params = None
    if kpi_params:
        payload, wide = await asyncio.gather(
            _call(request, "GET", "/v1/admin/chat/rooms", params=params),
            _call(request, "GET", "/v1/admin/chat/rooms", params=kpi_params),
        )
    else:
        payload = await _call(request, "GET", "/v1/admin/chat/rooms", params=params)
        wide = payload

    for room in payload.get("data") or []:
        _label_room(room)

    wide_rows = wide.get("data") or []
    kpis = {
        "totalChats": wide.get("total", len(wide_rows)),
        "activeChats": sum(1 for r in wide_rows if not r.get("sealed")),
        "sealedChats": sum(1 for r in wide_rows if r.get("sealed")),
        "messagesTotal": sum(int(r.get("messageCount") or 0) for r in wide_rows),
    }
    personas = [{"value": p, "label": _persona_label(p)} for p in (wide.get("personaOptions") or [])]
    return {
        "rows": payload.get("data") or [],
        "total": payload.get("total", 0),
        "page": page,
        "pageSize": pageSize,
        "kpis": kpis,
        "personaOptions": personas,
    }


@router.get("/rooms/{room_id}/messages")
async def get_chat_messages(
    request: Request,
    room_id: str,
    page: int = 1,
    pageSize: int = 100,
    order: str = "asc",
    export: bool = False,
    reason: str = "",
):
    payload = await _call(
        request,
        "GET",
        f"/v1/admin/chat/rooms/{room_id}/messages",
        params={"page": page, "pageSize": min(pageSize, 500), "order": order, "export": str(export).lower(), "reason": reason},
        reason=reason,
    )
    if isinstance(payload.get("room"), dict):
        _label_room(payload["room"])
    for msg in payload.get("data") or []:
        _label_party(msg.get("sender"))
    action = "CHAT_THREAD_EXPORTED" if export else "CHAT_THREAD_VIEWED"
    audit.record(
        module="chat",
        target=room_id,
        action=action,
        reason=reason or ("Admin exported chat thread" if export else "Admin viewed chat thread"),
        ip=_client_ip(request),
    )
    return payload


class SealIn(BaseModel):
    sealed: bool = True
    reason: str = Field(min_length=3, max_length=500)


@router.post("/rooms/{room_id}/seal")
async def seal_chat_room(request: Request, room_id: str, body: SealIn):
    result = await _call(
        request,
        "POST",
        f"/v1/admin/chat/rooms/{room_id}/seal",
        json_body={"sealed": body.sealed},
        reason=body.reason,
    )
    if isinstance(result, dict):
        _label_room(result)
    audit.record(
        module="chat",
        target=room_id,
        action="CHAT_ROOM_SEALED" if body.sealed else "CHAT_ROOM_UNSEALED",
        reason=body.reason,
        ip=_client_ip(request),
    )
    return result


class MuteIn(BaseModel):
    hours: int = Field(default=24, ge=1, le=720)
    reason: str = Field(min_length=3, max_length=500)


class UnmuteIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@router.post("/users/{user_id}/mute")
async def mute_chat_user(request: Request, user_id: str, body: MuteIn):
    result = await _call(
        request,
        "POST",
        f"/v1/admin/chat/users/{user_id}/mute",
        json_body={"hours": body.hours},
        reason=body.reason,
    )
    audit.record(module="chat", target=user_id, action="CHAT_USER_MUTED", reason=body.reason, ip=_client_ip(request))
    return result


@router.post("/users/{user_id}/unmute")
async def unmute_chat_user(request: Request, user_id: str, body: UnmuteIn):
    result = await _call(
        request,
        "POST",
        f"/v1/admin/chat/users/{user_id}/unmute",
        json_body={},
        reason=body.reason,
    )
    audit.record(module="chat", target=user_id, action="CHAT_USER_UNMUTED", reason=body.reason, ip=_client_ip(request))
    return result
