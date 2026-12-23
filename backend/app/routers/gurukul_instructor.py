"""Module 04.06 — Gurukul Instructor persona: overview + 3 doc-defined views.

KPIs per doc/04-personas/04-06-gurukul-instructor.md; rows from the new
/v1/admin/gurukul/* surface plus existing courses review endpoints.
"""

from datetime import datetime, timedelta, timezone
import asyncio

from fastapi import APIRouter, HTTPException, Query, Request

from app.upstream import get_http, pass_through_headers

router = APIRouter(prefix="/api/personas/gurukul-instructor", tags=["gurukul"])

INSTRUCTOR_PROFILES = {"gurukulinstructor", "gurukul_instructor", "instructor", "teacher"}


def _now():
    return datetime.now(timezone.utc)


def _parse_dt(value) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def _in_last_days(row_time, days: int) -> bool:
    dt = _parse_dt(row_time)
    if dt is None:
        return False
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt >= _now() - timedelta(days=days)


async def _get(client, headers, path, **params):
    resp = await client.request("GET", path, headers=headers, params=params)
    if resp.status_code in (401, 403):
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    if resp.status_code >= 400:
        raise HTTPException(status_code=502, detail=f"upstream {path} returned {resp.status_code}")
    payload = resp.json()
    if isinstance(payload, dict) and isinstance(payload.get("error"), dict):
        raise HTTPException(status_code=502, detail=payload["error"].get("message", "UPSTREAM_ERROR"))
    return payload


def _rows(payload) -> list[dict]:
    data = payload.get("data") or payload.get("items") or [] if isinstance(payload, dict) else []
    return [r for r in data if isinstance(r, dict)]


async def _fetch_all_pages(client, headers, path: str, params: dict | None = None, max_pages: int = 20) -> list[dict]:
    """Page through every upstream result so search/filters cover the full dataset.

    pageSize stays at 100 — the upstream gurukul endpoints validate le=100."""
    rows: list[dict] = []
    base = {k: v for k, v in (params or {}).items() if v not in (None, "")}
    page = 1
    while page <= max_pages:
        payload = await _get(client, headers, path, page=page, pageSize=100, **base)
        batch = _rows(payload)
        rows.extend(batch)
        total = payload.get("total") if isinstance(payload, dict) else None
        if not batch or (isinstance(total, int) and len(rows) >= total) or len(batch) < 100:
            break
        page += 1
    return rows


def _options(rows: list[dict], key: str) -> list[dict]:
    values = sorted({str(r.get(key) or "").strip() for r in rows if str(r.get(key) or "").strip()})
    return [{"value": v, "label": v} for v in values]


@router.get("/overview")
async def overview(request: Request):
    client = get_http(request)
    headers = pass_through_headers(request)

    users_payload = await _get(client, headers, "/v1/admin/users", page=1, pageSize=100)
    users = _rows(users_payload)
    instructors = [u for u in users if str(u.get("primaryProfile") or u.get("activeProfile") or "").lower() in INSTRUCTOR_PROFILES]

    courses = _rows(await _get(client, headers, "/v1/admin/gurukul/courses", page=1, pageSize=100))
    questions = _rows(await _get(client, headers, "/v1/admin/gurukul/questions", page=1, pageSize=100))
    answered = [q for q in questions if q.get("answered") or q.get("answer")]

    return {
        "kpis": {
            "totalInstructors": len(instructors),
            "activeCourses": sum(1 for c in courses if str(c.get("status", "")).lower() in ("published", "live", "active")),
            "totalEnrollments": sum(int(c.get("enrollments") or 0) for c in courses),
            "completions30d": sum(int(c.get("completions30d") or 0) for c in courses),
            "questionsAnsweredPct": round(len(answered) / len(questions) * 100) if questions else 0,
        },
        "recentCourses": courses[:5],
        "recentQuestions": questions[:5],
    }


@router.get("/academic-studio")
async def academic_studio(request: Request, type: str = "", category: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    rows, wide = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/gurukul/studio", {"type": type}),
        _fetch_all_pages(client, headers, "/v1/admin/gurukul/studio"),
    )
    if type:
        rows = [r for r in rows if type.lower() in str(r.get("itemType") or r.get("type") or "").lower()]
    if category:
        rows = [r for r in rows if category.lower() in str(r.get("category") or "").lower()]
    published = [r for r in wide if r.get("publishedAt") or str(r.get("status", "")).lower() == "published"]
    ratings = [float(r.get("rating") or 0) for r in wide if isinstance(r.get("rating"), (int, float)) and r.get("rating")]
    return {
        "kpis": {
            "published": len(published),
            "drafts": len(wide) - len(published),
            "views30d": sum(int(r.get("views") or r.get("viewsCount") or 0) for r in wide if _in_last_days(r.get("publishedAt"), 30)),
            "avgRating": round(sum(ratings) / len(ratings), 1) if ratings else None,
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
        "categoryOptions": _options(wide, "category"),
    }


@router.get("/batches-questions")
async def batches_questions(request: Request, status: str = "", answered: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    batches, questions, wide_b, wide_q = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/gurukul/batches", {"status": status}),
        _fetch_all_pages(client, headers, "/v1/admin/gurukul/questions", {"answered": answered}),
        _fetch_all_pages(client, headers, "/v1/admin/gurukul/batches"),
        _fetch_all_pages(client, headers, "/v1/admin/gurukul/questions"),
    )
    if status:
        batches = [b for b in batches if status.lower() in str(b.get("status") or "").lower()]
    if answered in ("true", "false"):
        want_answered = answered == "true"
        questions = [q for q in questions if bool(q.get("answered") or q.get("answer")) is want_answered]
    answered_rows = [q for q in wide_q if q.get("answered") or q.get("answer")]
    response_times = []
    for q in answered_rows:
        asked, done = _parse_dt(q.get("askedAt") or q.get("createdAt")), _parse_dt(q.get("answeredAt"))
        if asked and done:
            response_times.append((done - asked).total_seconds() / 3600)
    return {
        "kpis": {
            "activeBatches": sum(1 for b in wide_b if str(b.get("status", "")).lower() in ("active", "ongoing", "live")),
            "totalStudents": sum(int(b.get("studentsCount") or len(b.get("students") or [])) for b in wide_b),
            "openQuestions": len(wide_q) - len(answered_rows),
            "avgResponseHours": round(sum(response_times) / len(response_times), 1) if response_times else None,
        },
        "rows": batches,
        "total": len(batches),
        "page": 1,
        "pageSize": len(batches) or 1,
        "tabsData": {
            "batches": {"rows": batches, "total": len(batches)},
            "questions": {"rows": questions, "total": len(questions)},
        },
    }


@router.get("/course-builder")
async def course_builder(request: Request, status: str = "", category: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    rows, wide = await asyncio.gather(
        _fetch_all_pages(client, headers, "/v1/admin/gurukul/courses", {"status": status}),
        _fetch_all_pages(client, headers, "/v1/admin/gurukul/courses"),
    )
    if status:
        rows = [r for r in rows if status.lower() in str(r.get("status") or r.get("reviewStatus") or "").lower()]
    if category:
        rows = [r for r in rows if category.lower() in str(r.get("category") or "").lower()]

    def _status(c: dict) -> str:
        return str(c.get("status") or c.get("reviewStatus") or "draft").lower()

    return {
        "kpis": {
            "total": len(wide),
            "published": sum(1 for c in wide if _status(c) in ("published", "live", "active")),
            "pendingApproval": sum(1 for c in wide if _status(c) in ("pending", "inreview", "in_review", "submitted")),
            "draft": sum(1 for c in wide if _status(c) == "draft"),
        },
        "rows": rows,
        "total": len(rows),
        "page": 1,
        "pageSize": len(rows) or 1,
        "categoryOptions": _options(wide, "category"),
    }
