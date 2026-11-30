"""Module 07 — Audit Log: the platform's memory.

Merges the gateway's local JSONL trail (every superadmin-console action) with
the upstream platform audit (/v1/admin/audit, which carries before/after
diffs) into one immutable, read-only view. There are deliberately NO mutation
routes here — the log is the trust anchor for every other module.

Exports of the filtered view are audited themselves (export-of-exports).
"""

import csv
import io
import json
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import Response

from app import audit
from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api/audit", tags=["audit"])


def _parse_dt(value: str) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _in_last(ts: str, days: int) -> bool:
    dt = _parse_dt(ts)
    return dt is not None and dt >= datetime.now(timezone.utc) - timedelta(days=days)


def _local_entries() -> list[dict]:
    path = audit.ADMIN_AUDIT_FILE
    if not path.exists():
        return []
    entries = []
    for line in path.read_text().splitlines():
        try:
            e = json.loads(line)
        except json.JSONDecodeError:
            continue
        action = str(e.get("action", ""))
        entries.append({
            "id": f"gw-{abs(hash(line)) & 0xFFFFFFFFFFFF:x}",
            "ts": e.get("ts", ""),
            "source": "console",
            "operator": e.get("operator", "superadmin"),
            "module": e.get("module", ""),
            "action": action,
            "target": str(e.get("target", "")),
            "reason": str(e.get("reason", "")),
            "ip": e.get("ip") or "",
            "status": "attempted" if action.startswith("attempted") else "performed",
            "previousState": None,
            "newState": None,
        })
    return entries


async def _upstream_entries(client, headers) -> list[dict]:
    resp = await client.request("GET", "/v1/admin/audit", headers=headers)
    if resp.status_code >= 400:
        return []  # upstream audit unavailable — console trail still served
    payload = resp.json()
    rows = payload.get("data") or payload.get("items") or (payload if isinstance(payload, list) else [])
    entries = []
    for e in rows:
        if not isinstance(e, dict):
            continue
        entries.append({
            "id": str(e.get("id", "")),
            "ts": e.get("at") or e.get("createdAt") or e.get("timestamp") or e.get("ts") or "",
            "source": "platform",
            "operator": e.get("adminEmail") or e.get("adminId") or "unknown",
            "module": str(e.get("module", "")),
            "action": str(e.get("action", "")),
            "target": str(e.get("targetId") or e.get("target_user_id") or ""),
            "reason": str(e.get("reason", "")),
            "ip": e.get("ipAddress") or e.get("ip") or "",
            "status": "performed",
            "previousState": e.get("previousState"),
            "newState": e.get("newState") or e.get("newStateSnapshot"),
        })
    return entries


async def _merged(request: Request) -> list[dict]:
    upstream = []
    try:
        client = get_http(request)
        headers = pass_through_headers(request)
        upstream = await _upstream_entries(client, headers)
    except Exception:
        upstream = []
    return _local_entries() + upstream


def _apply_filters(entries, operator, module, action, target, search, date_from, date_to):
    out = entries
    if operator:
        needle = operator.lower()
        out = [e for e in out if needle in e["operator"].lower()]
    if module:
        needle = module.lower()
        out = [e for e in out if needle in e["module"].lower()]
    if action:
        needle = action.lower()
        out = [e for e in out if needle in e["action"].lower()]
    if target:
        needle = target.lower()
        out = [e for e in out if needle in e["target"].lower()]
    if search:
        needle = search.lower()
        out = [e for e in out if needle in e["reason"].lower() or needle in e["target"].lower()]
    if date_from or date_to:
        start = _parse_dt(date_from) if date_from else None
        end = (_parse_dt(date_to) + timedelta(days=1)) if date_to else None
        kept = []
        for e in out:
            dt = _parse_dt(e["ts"])
            if dt is None:
                continue
            if start and dt < start:
                continue
            if end and dt >= end:
                continue
            kept.append(e)
        out = kept
    out.sort(key=lambda e: e["ts"], reverse=True)
    return out


@router.get("/entries")
async def audit_entries(
    request: Request,
    operator: str = "",
    module: str = "",
    action: str = "",
    target: str = "",
    search: str = "",
    dateFrom: str = "",
    dateTo: str = "",
    page: int = Query(1, ge=1),
    pageSize: int = Query(50, ge=1, le=200),
):
    entries = _apply_filters(await _merged(request), operator, module, action, target, search, dateFrom, dateTo)
    total = len(entries)
    start = (page - 1) * pageSize
    return {
        "entries": entries[start:start + pageSize],
        "total": total,
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/kpis")
async def audit_kpis(request: Request):
    entries = await _merged(request)
    by_operator: dict[str, int] = {}
    by_module: dict[str, int] = {}
    for e in entries:
        by_operator[e["operator"]] = by_operator.get(e["operator"], 0) + 1
        by_module[e["module"] or "—"] = by_module.get(e["module"] or "—", 0) + 1
    return {
        "kpis": {
            "actions24h": sum(1 for e in entries if _in_last(e["ts"], 1)),
            "actions30d": sum(1 for e in entries if _in_last(e["ts"], 30)),
            "byOperator": by_operator,
            "byModule": by_module,
            "attempted": sum(1 for e in entries if e["status"] == "attempted"),
            "exports30d": sum(1 for e in entries if _in_last(e["ts"], 30)
                              and ("export" in e["action"].lower() or e["module"] == "reports")),
            "total": len(entries),
        }
    }


@router.get("/export")
async def audit_export(
    request: Request,
    format: str = Query(pattern="^(csv|json)$"),
    reason: str = Query(min_length=3),
    operator: str = "",
    module: str = "",
    action: str = "",
    target: str = "",
    search: str = "",
    dateFrom: str = "",
    dateTo: str = "",
):
    entries = _apply_filters(await _merged(request), operator, module, action, target, search, dateFrom, dateTo)
    columns = ["ts", "source", "operator", "module", "action", "target", "status", "reason", "ip"]
    audit.record(
        module="audit",
        target="audit-log",
        action=f"export_{format}",
        reason=f"{reason} | rows={len(entries)} filters: module={module or '-'} action={action or '-'} range={dateFrom or '…'}→{dateTo or '…'}",
        ip=request.client.host if request.client else None,
    )
    if format == "csv":
        buffer = io.StringIO()
        writer = csv.DictWriter(buffer, fieldnames=columns, extrasaction="ignore")
        writer.writeheader()
        for e in entries:
            writer.writerow({k: e.get(k, "") for k in columns})
        return Response(buffer.getvalue(), media_type="text/csv",
                        headers={"Content-Disposition": "attachment; filename=audit-log.csv"})
    return Response(json.dumps(entries, ensure_ascii=False, indent=1), media_type="application/json",
                    headers={"Content-Disposition": "attachment; filename=audit-log.json"})
