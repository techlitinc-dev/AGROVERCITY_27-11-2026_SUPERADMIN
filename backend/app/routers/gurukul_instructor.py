"""Module 04.06 — Gurukul Instructor persona: overview + 3 doc-defined views.

KPIs per doc/04-personas/04-06-gurukul-instructor.md; rows from the new
/v1/admin/gurukul/* surface plus existing courses review endpoints.
"""

from datetime import datetime, timedelta, timezone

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
async def academic_studio(request: Request, type: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/gurukul/studio", type=type, page=page, pageSize=min(pageSize, 100))
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/gurukul/studio", page=1, pageSize=100))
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
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }


@router.get("/batches-questions")
async def batches_questions(request: Request, status: str = "", answered: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    batches_payload = await _get(client, headers, "/v1/admin/gurukul/batches", status=status, page=page, pageSize=min(pageSize, 100))
    questions_payload = await _get(client, headers, "/v1/admin/gurukul/questions", answered=answered, page=page, pageSize=min(pageSize, 100))
    batches = _rows(batches_payload)
    questions = _rows(questions_payload)
    wide_q = _rows(await _get(client, headers, "/v1/admin/gurukul/questions", page=1, pageSize=100))
    wide_b = _rows(await _get(client, headers, "/v1/admin/gurukul/batches", page=1, pageSize=100))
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
        "total": batches_payload.get("total", len(batches)),
        "page": page,
        "pageSize": pageSize,
        "tabsData": {
            "batches": {"rows": batches, "total": batches_payload.get("total", len(batches))},
            "questions": {"rows": questions, "total": questions_payload.get("total", len(questions))},
        },
    }


@router.get("/course-builder")
async def course_builder(request: Request, status: str = "", page: int = 1, pageSize: int = 50):
    client = get_http(request)
    headers = pass_through_headers(request)
    payload = await _get(client, headers, "/v1/admin/gurukul/courses", status=status, page=page, pageSize=pageSize)
    rows = _rows(payload)
    wide = _rows(await _get(client, headers, "/v1/admin/gurukul/courses", page=1, pageSize=100))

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
        "total": payload.get("total", len(rows)),
        "page": page,
        "pageSize": pageSize,
    }
