"""Module 03 — Users & KYC: directory, user 360°, KYC queue + audited actions.

Proxies the upstream admin API and records every state-changing action in the
local audit trail (doc/03-users-and-kyc.md — reason mandatory for all actions).
Upstream mutations are forwarded with the X-Audit-Reason header so the
upstream audit log records the operator's reason as well.
"""

import asyncio

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field, model_validator

from app import audit
from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api", tags=["users"])

# Superadmin persona keys -> upstream role strings (upstream VALID_PROFILES).
PERSONA_ROLES = {
    "farmer": "farmer",
    "agriMarketSeller": "agriMarketSeller",
    "agriVyapari": "broker",
    "equipmentOwner": "equipmentOwner",
    "farmLandlord": "farmLandlord",
    "gurukulInstructor": "instructor",
    "milkVendor": "milkSeller",
    "transporter": "transporter",
    "womenHub": "womenHub",
}

USER_LIST_PARAMS = (
    "q", "role", "status", "kyc_status", "is_blocked", "state", "district",
    "start_date", "end_date", "page", "limit", "pageSize", "sort_by", "order",
)

ACTION_TIMEOUT = 15.0


async def _proxy(request: Request, method: str, upstream_path: str, *, params=None, json_body=None, extra_headers=None):
    """Forward to the upstream API, passing auth + audit headers through."""
    client = get_http(request)
    headers = pass_through_headers(request)
    if extra_headers:
        headers.update(extra_headers)
    upstream = await client.request(method, upstream_path, params=params, json=json_body, headers=headers)
    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        media_type=upstream.headers.get("content-type", "application/json"),
    )


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("/users")
async def list_users(request: Request):
    """Directory listing — query params pass through to /v1/admin/users."""
    params = {k: v for k, v in request.query_params.items() if k in USER_LIST_PARAMS}
    return await _proxy(request, "GET", "/v1/admin/users", params=params or None)


@router.get("/users/stats")
async def users_stats(request: Request):
    """Directory KPIs: upstream stats + a KYC-verified % computed from the list.

    The verified percentage needs per-user kyc_status, so the (seed-scale)
    user list is scanned; fields absent from the stats endpoint otherwise.
    """
    client = get_http(request)
    headers = pass_through_headers(request)

    async def safe(path):
        try:
            resp = await client.get(path, headers=headers)
            if resp.status_code >= 400:
                return None
            return resp.json()
        except Exception:
            return None

    stats, first_page = await asyncio.gather(
        safe("/api/v1/admin/users/stats"),
        safe("/v1/admin/users?page=1&pageSize=100"),
    )

    users = (first_page or {}).get("data") or []
    total_pages = (first_page or {}).get("totalPages") or 1
    if total_pages > 1:  # fetch remaining pages (bounded) for an accurate %
        for page in range(2, min(total_pages, 10) + 1):
            more = await safe(f"/v1/admin/users?page={page}&pageSize=100")
            if not more:
                break
            users.extend(more.get("data") or [])

    with_kyc = [u for u in users if u.get("kycStatus")]
    verified_pct = (
        round(100 * sum(1 for u in with_kyc if u.get("kycStatus") == "verified") / len(with_kyc), 1)
        if with_kyc else None
    )

    out = dict(stats or {})
    out["kycVerifiedPct"] = verified_pct
    return out


@router.get("/users/{user_id}")
async def user_detail(user_id: str, request: Request):
    """User 360° bundle: profile, per-feature activity counts, KYC — each
    section degrades independently (inline `error`)."""
    client = get_http(request)
    headers = pass_through_headers(request)

    async def section(name: str, path: str):
        try:
            resp = await client.get(path, headers=headers)
            if resp.status_code >= 400:
                return name, {"error": f"upstream returned {resp.status_code}"}
            return name, {"data": resp.json(), "error": None}
        except Exception as exc:
            return name, {"error": str(exc) or "fetch failed"}

    sections = await asyncio.gather(
        section("profile", f"/v1/admin/users/{user_id}/summary"),
        section("activity", f"/v1/admin/users/{user_id}/content/summary"),
        section("kyc", f"/v1/admin/users/{user_id}/kyc"),
        section("reviews", f"/v1/admin/users/{user_id}/content/reviews?page=1&pageSize=20"),
    )
    return {"userId": user_id, **dict(sections)}


USER_PAGE_PARAMS = ("page", "limit", "pageSize")


@router.get("/users/{user_id}/activities")
async def user_activities(user_id: str, request: Request):
    """Itemized per-user activity log — every event, paginated upstream."""
    params = {k: v for k, v in request.query_params.items() if k in USER_PAGE_PARAMS}
    return await _proxy(request, "GET", f"/v1/admin/users/{user_id}/activities", params=params or None)


@router.get("/users/{user_id}/logins")
async def user_logins(user_id: str, request: Request):
    """Login history — one entry per login with device, IP, geo, method, status.
    Real data only: empty until the upstream records login history (no
    fabricated entries)."""
    params = {k: v for k, v in request.query_params.items() if k in USER_PAGE_PARAMS}
    return await _proxy(request, "GET", f"/v1/admin/users/{user_id}/logins", params=params or None)


@router.get("/users/{user_id}/sessions")
async def user_sessions(user_id: str, request: Request):
    """Live sessions for the user (device, IP, last-active, current flag).
    Real data only: empty until the upstream exposes a session registry."""
    return await _proxy(request, "GET", f"/v1/admin/users/{user_id}/sessions")


@router.get("/users/{user_id}/audit-trail")
async def user_audit_trail(user_id: str, request: Request):
    """Admin actions recorded upstream against this user, paginated."""
    params = {k: v for k, v in request.query_params.items() if k in USER_PAGE_PARAMS}
    return await _proxy(request, "GET", f"/v1/admin/users/{user_id}/audit-trail", params=params or None)


class SessionsRevokeIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)
    session_id: str = Field(default="all", max_length=120)  # "all" or one session id


@router.post("/users/{user_id}/sessions/revoke")
async def revoke_user_sessions(user_id: str, request: Request, payload: SessionsRevokeIn):
    """Force-logout the user's sessions ('all' or a single session id).
    Reason mandatory — forwarded upstream and recorded locally."""
    reason = payload.reason.strip()
    resp = await _proxy(
        request, "POST", f"/v1/admin/users/{user_id}/sessions/revoke",
        json_body={"session_id": payload.session_id},
        extra_headers={"X-Audit-Reason": reason},
    )
    if resp.status_code < 400:
        audit.record(
            module="users",
            target=user_id,
            action="sessions_revoked",
            reason=f"{reason} (session: {payload.session_id})",
            ip=_client_ip(request),
        )
    return resp


class StatusActionIn(BaseModel):
    action: str = Field(pattern="^(suspend|reactivate)$")
    reason: str = Field(min_length=3, max_length=500)


@router.post("/users/{user_id}/status")
async def set_user_status(user_id: str, request: Request, payload: StatusActionIn):
    """Suspend or reactivate a user. Reason mandatory — sent in the upstream
    body and recorded in the local audit trail."""
    status = "SUSPENDED" if payload.action == "suspend" else "ACTIVE"
    reason = payload.reason.strip()
    resp = await _proxy(
        request, "POST", f"/v1/admin/users/{user_id}/status",
        json_body={"status": status, "reason": reason},
        extra_headers={"X-Audit-Reason": reason},
    )
    if resp.status_code < 400:
        audit.record(
            module="users",
            target=user_id,
            action=payload.action,
            reason=payload.reason.strip(),
            ip=_client_ip(request),
        )
    return resp


class ReasonIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@router.post("/users/{user_id}/reset-mpin")
async def reset_mpin(user_id: str, request: Request, payload: ReasonIn):
    """Issue an MPIN reset. Reason mandatory. Any temporary MPIN the upstream
    returns is passed through and shown once by the UI."""
    resp = await _proxy(
        request, "POST", f"/v1/admin/auth/users/{user_id}/reset-mpin",
        json_body={},
        extra_headers={"X-Audit-Reason": payload.reason.strip()},
    )
    if resp.status_code < 400:
        audit.record(
            module="users",
            target=user_id,
            action="mpin_reset",
            reason=payload.reason.strip(),
            ip=_client_ip(request),
        )
    return resp


class UserCreateIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)  # upstream caps at 100
    phone: str = Field(pattern=r"^\+?[0-9]{10,15}$")  # upstream caps at 15 chars
    persona: str = Field(pattern=f"^({'|'.join(PERSONA_ROLES)})$")
    email: str | None = Field(default=None, max_length=200)
    state: str | None = Field(default=None, max_length=120)
    district: str | None = Field(default=None, max_length=120)
    status: str = Field(default="ACTIVE", pattern="^(ACTIVE|SUSPENDED)$")
    kyc_status: str = Field(default="PENDING", pattern="^(PENDING|VERIFIED|REJECTED)$")
    reason: str = Field(min_length=3, max_length=500)


@router.post("/users", status_code=201)
async def create_user(request: Request, payload: UserCreateIn):
    """Create a user from the superadmin side, then issue an initial OTP.

    The upstream ignores any mpin on creation, so credentials are bootstrapped
    via the admin reset flow: the returned OTP is shown once to the operator,
    and the user sets their own MPIN through the standard reset flow.
    """
    reason = payload.reason.strip()
    role = PERSONA_ROLES[payload.persona]
    client = get_http(request)
    headers = pass_through_headers(request)
    headers["X-Audit-Reason"] = reason

    create_body = {
        "phone": payload.phone.strip(),
        "name": payload.name.strip(),
        "email": payload.email,
        "primary_role": role,
        "roles": [role],
        "state": payload.state,
        "district": payload.district,
        "status": payload.status,
        "kyc_status": payload.kyc_status,
    }
    upstream = await client.post("/v1/admin/users", json=create_body, headers=headers)
    if upstream.status_code >= 400:
        return Response(
            content=upstream.content,
            status_code=upstream.status_code,
            media_type=upstream.headers.get("content-type", "application/json"),
        )

    created = upstream.json()
    uid = created.get("id") or created.get("uid") or ""

    otp = None
    warning = None
    if uid:
        try:
            otp_resp = await client.post(
                f"/v1/admin/auth/users/{uid}/reset-mpin", json={}, headers=headers
            )
            if otp_resp.status_code < 400:
                otp_body = otp_resp.json()
                otp = otp_body.get("otp") or otp_body.get("tempMpin")
            else:
                warning = f"user created but initial OTP issuance failed (upstream {otp_resp.status_code})"
        except Exception as exc:  # pragma: no cover - defensive
            warning = f"user created but initial OTP issuance failed: {exc}"

    audit.record(
        module="users",
        target=uid or payload.phone.strip(),
        action="user_created",
        reason=reason,
        ip=_client_ip(request),
    )
    return JSONResponse({"user": created, "initialOtp": otp, "warning": warning}, status_code=201)


class UserProfilePatchIn(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = Field(default=None, pattern=r"^\+?[0-9]{10,15}$")
    email: str | None = Field(default=None, max_length=200)
    state: str | None = Field(default=None, max_length=120)
    district: str | None = Field(default=None, max_length=120)
    address: str | None = Field(default=None, max_length=300)
    language: str | None = Field(default=None, max_length=50)
    bank_account_number: str | None = Field(default=None, max_length=40)
    bank_ifsc: str | None = Field(default=None, max_length=20)
    bank_name: str | None = Field(default=None, max_length=120)
    reason: str = Field(min_length=3, max_length=500)

    @model_validator(mode="after")
    def _at_least_one_field(self):
        if not any(v is not None for k, v in self.model_dump().items() if k != "reason"):
            raise ValueError("at least one profile field must be provided")
        return self


@router.patch("/users/{user_id}/profile")
async def update_user_profile(user_id: str, request: Request, payload: UserProfilePatchIn):
    """Edit a user's profile fields from the superadmin side. Reason mandatory."""
    reason = payload.reason.strip()
    patch = payload.model_dump(exclude={"reason"}, exclude_none=True)
    headers = pass_through_headers(request)
    headers["X-Audit-Reason"] = reason
    resp = await get_http(request).patch(
        f"/v1/admin/users/{user_id}/profile", json=patch, headers=headers
    )
    if resp.status_code < 400:
        audit.record(
            module="users",
            target=user_id,
            action="profile_updated",
            reason=reason,
            ip=_client_ip(request),
        )
    return Response(
        content=resp.content,
        status_code=resp.status_code,
        media_type=resp.headers.get("content-type", "application/json"),
    )


class KycOverrideIn(BaseModel):
    status: str = Field(
        pattern="^(VERIFIED|REJECTED|RESUBMISSION_REQUESTED|verified|rejected|pending)$"
    )
    remarks: str | None = Field(default=None, max_length=500)
    document_id: str | None = Field(default=None, max_length=120)
    reason: str = Field(min_length=3, max_length=500)


@router.put("/users/{user_id}/kyc")
async def override_user_kyc(user_id: str, request: Request, payload: KycOverrideIn):
    """Override a user's KYC state from the superadmin side — adds resubmission
    requests alongside the queue's approve/reject. Reason mandatory.

    The upstream saves the status before its user-notification call, and that
    notification pipeline has no timeout (it can hang for RESUBMISSION_REQUESTED).
    Cap the wait; on timeout, re-read the status and report honestly."""
    reason = payload.reason.strip()
    body = {"status": payload.status}
    if payload.remarks:
        body["remarks"] = payload.remarks.strip()
    if payload.document_id:
        body["document_id"] = payload.document_id
    headers = pass_through_headers(request)
    headers["X-Audit-Reason"] = reason
    client = get_http(request)
    try:
        resp = await asyncio.wait_for(
            client.put(f"/v1/admin/users/{user_id}/kyc", json=body, headers=headers),
            timeout=KYC_OVERRIDE_TIMEOUT,
        )
    except (TimeoutError, httpx.TimeoutException):
        applied = await _kyc_status_matches(client, headers, user_id, payload.status)
        if applied:
            audit.record(
                module="users",
                target=user_id,
                action="kyc_override",
                reason=f"{reason} (user notification timed out upstream)",
                ip=_client_ip(request),
            )
            return JSONResponse(
                {
                    "success": True,
                    "applied": True,
                    "warning": "KYC status was updated, but the upstream user-notification timed out and may not have been delivered.",
                }
            )
        return JSONResponse(
            {"success": False, "applied": False, "error": "upstream timed out and the KYC status change could not be confirmed"},
            status_code=504,
        )
    if resp.status_code < 400:
        audit.record(
            module="users",
            target=user_id,
            action="kyc_override",
            reason=reason,
            ip=_client_ip(request),
        )
    return Response(
        content=resp.content,
        status_code=resp.status_code,
        media_type=resp.headers.get("content-type", "application/json"),
    )


KYC_OVERRIDE_TIMEOUT = 20.0


async def _kyc_status_matches(client, headers, user_id: str, expected: str) -> bool:
    """Re-read the user's KYC status upstream after a timed-out override; True
    only when the change verifiably landed."""
    try:
        check = await asyncio.wait_for(
            client.get(f"/v1/admin/users/{user_id}/kyc", headers=headers),
            timeout=10.0,
        )
        if check.status_code >= 400:
            return False
        actual = str(check.json().get("kycStatus") or "").upper()
        return actual == expected.upper()
    except Exception:
        return False


@router.get("/kyc/queue")
async def kyc_queue(request: Request):
    params = {k: v for k, v in request.query_params.items() if k in ("status", "page", "pageSize")}
    return await _proxy(request, "GET", "/v1/admin/kyc/queue", params=params or None)


class KycVerifyIn(BaseModel):
    comment: str | None = Field(default=None, max_length=500)


@router.post("/kyc/{doc_id}/verify")
async def kyc_verify(doc_id: str, request: Request, payload: KycVerifyIn):
    reason = "kyc_approved" + (f" - {payload.comment.strip()}" if payload.comment and payload.comment.strip() else "")
    resp = await _proxy(
        request, "POST", f"/v1/admin/kyc/{doc_id}/verify",
        json_body={"comment": payload.comment} if payload.comment else {},
        extra_headers={"X-Audit-Reason": reason},
    )
    if resp.status_code < 400:
        audit.record(module="kyc", target=doc_id, action="kyc_approved", reason=reason, ip=_client_ip(request))
    return resp


class KycRejectIn(BaseModel):
    remark: str = Field(min_length=3, max_length=500)


@router.post("/kyc/{doc_id}/reject")
async def kyc_reject(doc_id: str, request: Request, payload: KycRejectIn):
    """Reject a KYC document. Remark is mandatory (doc) — the user sees it."""
    resp = await _proxy(
        request, "POST", f"/v1/admin/kyc/{doc_id}/reject",
        json_body={"remark": payload.remark.strip()},
        extra_headers={"X-Audit-Reason": f"kyc_rejected - {payload.remark.strip()}"},
    )
    if resp.status_code < 400:
        audit.record(
            module="kyc",
            target=doc_id,
            action="kyc_rejected",
            reason=payload.remark.strip(),
            ip=_client_ip(request),
        )
    return resp
