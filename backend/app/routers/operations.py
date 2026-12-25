"""Operations engine — one generic, audited gateway for persona/platform ops.

Every feature here maps 1:1 onto verified upstream admin endpoints (swagger):
list (GET) plus row actions (approve/reject/edit/update/delete/create) with
request bodies taken from the upstream OpenAPI schemas. Features appear in the
SPA only through GET /api/operations/catalog, so nothing renders without a
real endpoint behind it. Every mutating call is written to the audit log.
"""

from dataclasses import dataclass, field
import asyncio
import re

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from app import audit
from app.upstream import get_http, pass_through_headers


def _transport_error(exc: Exception) -> HTTPException:
    """Gateway-side failure talking to the upstream (D10): timeouts are 504,
    connection/transport failures 502. Only the exception class is exposed —
    never connection strings or internal details."""
    if isinstance(exc, httpx.TimeoutException):
        return HTTPException(status_code=504, detail="upstream timed out")
    return HTTPException(status_code=502, detail=f"upstream unreachable ({exc.__class__.__name__})")


def _relay_upstream_error(resp: httpx.Response) -> HTTPException:
    """Map an upstream >=400 response (D10): client errors keep their original
    status and safe message so the SPA can show real validation failures;
    upstream 5xx becomes 502 (bad upstream), never a generic outage. 401 keeps
    the session-expired contract the SPA relies on."""
    if resp.status_code == 401:
        return HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    detail = f"upstream returned {resp.status_code}"
    try:
        err = resp.json().get("error", {})
        if isinstance(err, dict):
            detail = err.get("message") or detail
    except Exception:
        pass  # non-JSON upstream error body — keep the generic detail
    if 400 <= resp.status_code < 500:
        return HTTPException(status_code=resp.status_code, detail=str(detail)[:300])
    return HTTPException(status_code=502, detail=str(detail)[:300])

router = APIRouter(prefix="/api/operations", tags=["operations"])

# Column render kinds understood by the SPA.
TEXT, NUM, MONEY, DATE, BADGE = "text", "num", "money", "date", "badge"


@dataclass(frozen=True)
class ActionField:
    key: str
    label: str
    kind: str = TEXT  # text | textarea | number | boolean
    required: bool = False
    placeholder: str = ""


@dataclass(frozen=True)
class Action:
    key: str
    label: str
    method: str  # GET|POST|PUT|PATCH|DELETE
    path: str  # upstream path; {id} is replaced with the row target
    fields: tuple[ActionField, ...] = ()
    reason_field: str | None = None  # upstream body field receiving the reason
    body_constants: dict = field(default_factory=dict)  # extra static body values
    audit_header: bool = False  # upstream requires the reason as X-Audit-Reason header
    confirm: bool = False  # SPA asks for explicit confirmation (destructive)
    tone: str = "primary"  # primary | danger


@dataclass(frozen=True)
class Feature:
    key: str
    persona: str  # persona key from lib/personas, or "platform" for global ops
    title: str
    description: str
    list_path: str
    id_keys: tuple[str, ...] = ("id",)
    id_template: str | None = None  # e.g. "{followerId}/{id}" — overrides id_keys
    columns: tuple[tuple[str, str, str], ...] = ()  # (rowKey, label, kind)
    # (param, label, options[, kind[, field]]) — kind "date" renders a from/to
    # range matched client-side against `field` (defaults to param); empty
    # options on a select means choices are derived from the fetched rows.
    filters: tuple[tuple[str, str, tuple[tuple[str, str], ...], ...], ...] = ()
    search: bool = True
    actions: tuple[Action, ...] = ()


F = ActionField

FEATURES: tuple[Feature, ...] = (
    # ------------------------------------------------------------ platform ops
    Feature(
        key="ads_campaigns",
        persona="platform",
        title="Ad Campaigns (Manage)",
        description="Cross-persona ad campaigns — approve/reject and pause/resume (audited).",
        list_path="/v1/admin/ads",
        id_keys=("id", "adId"),
        columns=(
            ("id", "ID", TEXT),
            ("headline", "Campaign", TEXT),
            ("advertiserName", "Advertiser", TEXT),
            ("advertiserPersona", "Persona", BADGE),
            ("targetType", "Type", BADGE),
            ("placement", "Placement", TEXT),
            ("spentRupees", "Spend", MONEY),
            ("status", "Status", BADGE),
        ),
        filters=(("status", "Status", (("active", "Active"), ("paused", "Paused"), ("pending", "Pending"))),),
        actions=(
            Action("approve", "Approve", "POST", "/v1/admin/ads/{id}/approve", audit_header=True),
            Action("reject", "Reject", "POST", "/v1/admin/ads/{id}/reject",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger", audit_header=True),
            Action("pause", "Pause", "POST", "/v1/admin/ads/{id}/pause",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger", audit_header=True),
            Action("resume", "Resume", "POST", "/v1/admin/ads/{id}/resume",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", audit_header=True),
        ),
    ),
    Feature(
        key="approvals",
        persona="platform",
        title="Approvals",
        description="Approval requests across all personas and content types — maker-checker queue plus auto-approved (below-threshold) executions.",
        list_path="/v1/admin/approvals",
        id_keys=("approvalId", "id"),
        columns=(
            ("approvalId", "ID", TEXT),
            ("type", "Type", BADGE),
            ("title", "Title", TEXT),
            ("submittedBy", "Submitted by", TEXT),
            ("submittedAt", "Submitted", DATE),
            ("status", "Status", BADGE),
            ("decidedBy", "Decided by", TEXT),
        ),
        filters=(
            ("status", "Status", (("all", "All"), ("pending", "Pending"), ("approved", "Approved"), ("rejected", "Rejected"), ("auto", "Auto-approved"))),
            ("type", "Type", ()),
            ("submitted", "Submitted", (), "date", "submittedAt"),
        ),
        actions=(
            Action("approve", "Approve", "POST", "/v1/admin/approvals/{id}/approve"),
            Action("reject", "Reject", "POST", "/v1/admin/approvals/{id}/reject",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger"),
        ),
    ),
    Feature(
        key="ads",
        persona="platform",
        title="Ads",
        description="Advertisements submitted by users across personas — approve or reject.",
        list_path="/v1/admin/ads",
        id_keys=("adId", "id"),
        columns=(
            ("id", "ID", TEXT),
            ("headline", "Headline", TEXT),
            ("advertiserName", "Advertiser", TEXT),
            ("advertiserPersona", "Persona", BADGE),
            ("placement", "Placement", TEXT),
            ("status", "Status", BADGE),
            ("endDate", "Ends", DATE),
        ),
        filters=(("status", "Status", (("pending", "Pending"), ("active", "Active"), ("rejected", "Rejected"))),),
        actions=(
            Action("approve", "Approve", "POST", "/v1/admin/ads/{id}/approve"),
            Action("reject", "Reject", "POST", "/v1/admin/ads/{id}/reject",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger"),
        ),
    ),
    Feature(
        key="news",
        persona="platform",
        title="News & Articles",
        description="Platform news — create, edit and remove published items.",
        list_path="/v1/admin/content/news",
        id_keys=("newsId", "id"),
        columns=(
            ("id", "ID", TEXT),
            ("title", "Title", TEXT),
            ("category", "Category", BADGE),
            ("isBreaking", "Breaking", BADGE),
            ("source", "Source", TEXT),
            ("timestamp", "Published", DATE),
        ),
        actions=(
            Action("create", "New article", "POST", "/v1/admin/content/news",
                   fields=(
                       F("title", "Title", "textarea", True),
                       F("summary", "Summary", "textarea"),
                       F("category", "Category"),
                       F("status", "Status (draft/published)"),
                   )),
            Action("update", "Edit", "PUT", "/v1/admin/content/news/{id}",
                   fields=(
                       F("title", "Title", "textarea"),
                       F("summary", "Summary", "textarea"),
                       F("category", "Category"),
                       F("status", "Status (draft/published)"),
                   )),
            Action("unpublish", "Unpublish", "PUT", "/v1/admin/content/news/{id}",
                   fields=(),
                   body_constants={"status": "unpublished"},
                   confirm=True, tone="danger", audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/content/news/{id}", confirm=True, tone="danger"),
        ),
    ),
    Feature(
        key="land_record_documents",
        persona="platform",
        title="Land Record Documents (Verify)",
        description="Uploaded 7/12 documents — mark verified or rejected with a mandatory remark (rejection notifies the user, audited).",
        list_path="/v1/admin/land-records/documents",
        id_keys=("id",),
        id_template="{source}/{id}",
        columns=(
            ("uploadedAt", "Upload date", DATE),
            ("userName", "User", TEXT),
            ("userPersona", "Persona", BADGE),
            ("docNo", "Doc no", TEXT),
            ("village", "Village", TEXT),
            ("district", "District", TEXT),
            ("areaAcres", "Area (ac)", NUM),
            ("status", "Status", BADGE),
            ("verifier", "Verifier", TEXT),
        ),
        filters=(("status", "Status", (("pending", "Pending"), ("verified", "Verified"), ("rejected", "Rejected"))),),
        actions=(
            Action("verify", "Mark verified", "POST", "/v1/admin/land-records/documents/{source}/{id}/verify",
                   fields=(F("remark", "Remark (mandatory)", "textarea", True),),
                   body_constants={"status": "verified"}, reason_field="remark", audit_header=True),
            Action("reject", "Mark rejected", "POST", "/v1/admin/land-records/documents/{source}/{id}/verify",
                   fields=(F("remark", "Remark (mandatory, user notified)", "textarea", True),),
                   body_constants={"status": "rejected"}, reason_field="remark", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="tree_plantations",
        persona="platform",
        title="Tree Plantations (Survival)",
        description="Planted-tree records — mark survival verified or failed with a mandatory remark (audited).",
        list_path="/v1/admin/tree/plantations",
        id_keys=("id",),
        columns=(
            ("id", "Record", TEXT),
            ("plantingDate", "Planted", DATE),
            ("farmerName", "User", TEXT),
            ("userPersona", "Persona", BADGE),
            ("treeSpecies", "Species", TEXT),
            ("treeCount", "Trees", NUM),
            ("district", "District", TEXT),
            ("photoUrl", "Photo", TEXT),
            ("_survival", "Survival", BADGE),
        ),
        filters=(
            ("species", "Species", (("neem", "Neem"), ("banyan", "Banyan"))),
            ("status", "Survival", (("pending", "Pending"), ("verified", "Verified"), ("failed", "Failed"))),
            ("geotagged", "Geotag", (("true", "Geotagged only"),)),
        ),
        actions=(
            Action("verify", "Survival verified", "POST", "/v1/admin/tree/plantations/{id}/survival",
                   fields=(F("remark", "Field-verification remark (mandatory)", "textarea", True),),
                   body_constants={"status": "verified"}, reason_field="remark", audit_header=True),
            Action("fail", "Survival failed", "POST", "/v1/admin/tree/plantations/{id}/survival",
                   fields=(F("remark", "Remark (mandatory)", "textarea", True),),
                   body_constants={"status": "failed"}, reason_field="remark", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="ratings_reviews",
        persona="platform",
        title="Ratings & Reviews (Moderate)",
        description="User reviews — remove (soft delete), restore, or clear flags (all audited with mandatory reasons).",
        list_path="/v1/admin/ratings",
        id_keys=("id", "ratingId"),
        columns=(
            ("createdAt", "Date", DATE),
            ("raterName", "Reviewer", TEXT),
            ("raterPersona", "Persona", BADGE),
            ("providerName", "Reviewee", TEXT),
            ("bookingKind", "Context", BADGE),
            ("stars", "Rating", NUM),
            ("flagged", "Flag", BADGE),
            ("status", "Status", BADGE),
        ),
        filters=(
            ("stars", "Rating", (("5", "5★"), ("4", "4★"), ("3", "3★"), ("2", "2★"), ("1", "1★"))),
            ("flagged", "Flag", (("true", "Flagged"), ("false", "Unflagged"))),
            ("status", "Status", (("active", "Active"), ("removed", "Removed"))),
        ),
        actions=(
            Action("remove", "Remove review", "DELETE", "/v1/admin/ratings/{id}",
                   fields=(), confirm=True, tone="danger", audit_header=True),
            Action("restore", "Restore review", "POST", "/v1/admin/ratings/{id}/restore",
                   fields=(), audit_header=True),
            Action("clear_flag", "Clear flag", "POST", "/v1/admin/ratings/{id}/clear-flag",
                   fields=(F("note", "Note (mandatory)", "textarea", True),), reason_field="note", audit_header=True),
        ),
    ),
    Feature(
        key="scheme_applications",
        persona="platform",
        title="Scheme Applications (Moderate)",
        description="User scheme applications — update status with a mandatory remark (user notified, audited).",
        list_path="/v1/admin/schemes/applications",
        id_keys=("id", "applicationId"),
        id_template="{userId}/{id}",
        columns=(
            ("id", "Application", TEXT),
            ("submittedAt", "Date", DATE),
            ("userName", "User", TEXT),
            ("schemeName", "Scheme", TEXT),
            ("status", "Status", BADGE),
            ("lastUpdate", "Last update", DATE),
        ),
        filters=(("status", "Status", (("submitted", "Submitted"), ("underReview", "Under review"), ("approved", "Approved"), ("rejected", "Rejected"))),),
        actions=(
            Action("update_status", "Update status", "POST", "/v1/admin/schemes/applications/{userId}/{id}/status",
                   fields=(
                       F("status", "Status (submitted/underReview/approved/rejected)", TEXT, True),
                       F("remark", "Remark (mandatory)", "textarea", True),
                   ), reason_field="remark", audit_header=True),
        ),
    ),
    Feature(
        key="referral_attributions",
        persona="platform",
        title="Referrals (Moderate)",
        description="Referral rows — flag/unflag fraud (stops rewards) and reverse rewards (audited).",
        list_path="/v1/admin/referrals/attributions",
        id_keys=("referredUid", "id"),
        columns=(
            ("id", "ID", TEXT),
            ("referrerName", "Referrer", TEXT),
            ("referrerPersona", "Persona", BADGE),
            ("referredName", "Invitee", TEXT),
            ("referredPhone", "Mobile", TEXT),
            ("code", "Code", TEXT),
            ("status", "Reward status", BADGE),
            ("fraudFlag", "Fraud flag", BADGE),
        ),
        filters=(("status", "Reward", (("joined", "Joined"), ("credited", "Credited"), ("clawed_back", "Clawed back"))), ("flagged", "Fraud", (("true", "Flagged"), ("false", "Clean"))),),
        actions=(
            Action("flag", "Flag fraud", "POST", "/v1/admin/referrals/attributions/{id}/flag",
                   fields=(F("reason", "Reason", "textarea", True),),
                   body_constants={"action": "flag"}, reason_field="reason", confirm=True, tone="danger", audit_header=True),
            Action("unflag", "Unflag", "POST", "/v1/admin/referrals/attributions/{id}/flag",
                   fields=(F("reason", "Reason", "textarea", True),),
                   body_constants={"action": "unflag"}, reason_field="reason", audit_header=True),
            Action("reverse", "Reverse reward", "POST", "/v1/admin/referrals/attributions/{id}/reverse-reward",
                   fields=(F("reason", "Reason (fraud settlement)", "textarea", True),), reason_field="reason",
                   confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="coin_adjustments",
        persona="platform",
        title="Coin Adjustments (Financial)",
        description="Manual coin credit/debit corrections — audited; large values auto-route through maker-checker approval upstream.",
        list_path="/v1/admin/gamification/ledger",
        id_keys=("id",),
        columns=(
            ("id", "Entry", TEXT),
            ("at", "Timestamp", DATE),
            ("userName", "User", TEXT),
            ("amount", "Amount", NUM),
            ("source", "Source", BADGE),
            ("reason", "Reason", TEXT),
        ),
        actions=(
            Action("adjust", "Manual adjustment", "POST", "/v1/admin/gamification/adjust",
                   fields=(
                       F("uid", "User ID", TEXT, True),
                       F("deltaCoins", "Amount (use negative to debit)", "number", True),
                       F("marketValueRupees", "Market value (₹, optional)", "number"),
                   ), confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="gurukul_enrollments",
        persona="platform",
        title="Course Enrollments",
        description="All course enrollments with progress, completion and certificate state (read-only).",
        list_path="/v1/admin/gurukul/enrollments",
        id_keys=("id", "purchaseId"),
        columns=(
            ("id", "Enrollment", TEXT),
            ("createdAt", "Date", DATE),
            ("learnerName", "Learner", TEXT),
            ("courseId", "Course", TEXT),
            ("progressPercent", "Progress %", NUM),
            ("learningStatus", "Status", BADGE),
            ("certificateId", "Certificate", TEXT),
        ),
        filters=(("status", "Status", (("completed", "Completed"), ("inprogress", "In progress"), ("notstarted", "Not started"))),),
        actions=(),
    ),
    Feature(
        key="gurukul_certificates",
        persona="platform",
        title="Course Certificates (Verify)",
        description="Instructor-generated course completion certificates — edit recipient details, verify & issue to the learner, or reject.",
        list_path="/v1/admin/gurukul/certificates",
        id_keys=("id", "enrollmentId"),
        columns=(
            ("certificateId", "Certificate ID", TEXT),
            ("studentName", "Recipient name", TEXT),
            ("courseTitle", "Course", TEXT),
            ("instructorName", "Instructor", TEXT),
            ("certificateStatus", "Status", BADGE),
            ("certificateRequestedAt", "Requested", DATE),
            ("certificateIssuedAt", "Issued", DATE),
        ),
        filters=(("status", "Status", (
            ("pending_admin", "Pending verification"),
            ("awaiting_instructor", "Awaiting instructor"),
            ("approved", "Verified & issued"),
            ("rejected", "Rejected"),
        )),),
        actions=(
            Action("generate", "Generate certificate", "POST", "/v1/admin/gurukul/certificates/{id}/generate",
                   fields=(F("customNote", "Note on certificate (optional)", "textarea"),),
                   audit_header=True),
            Action("edit", "Edit user info", "PUT", "/v1/admin/gurukul/certificates/{id}",
                   fields=(
                       F("studentName", "Name on certificate", "text", True),
                       F("studentPhone", "Phone"),
                       F("village", "Village"),
                       F("district", "District"),
                       F("state", "State"),
                       F("certificateNote", "Certificate note", "textarea"),
                   ), audit_header=True),
            Action("verify", "Verify & issue", "POST", "/v1/admin/gurukul/certificates/{id}/verify",
                   fields=(
                       F("studentName", "Name on certificate", "text", True),
                       F("studentPhone", "Phone"),
                       F("village", "Village"),
                       F("district", "District"),
                       F("state", "State"),
                       F("certificateNote", "Certificate note", "textarea"),
                       F("reason", "Verification note", "textarea"),
                   ), reason_field="reason", audit_header=True),
            Action("reject", "Reject", "POST", "/v1/admin/gurukul/certificates/{id}/reject",
                   fields=(F("reason", "Rejection reason", "textarea", True),),
                   reason_field="reason", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="ai_crop_scans",
        persona="platform",
        title="AI Crop Scans (QA)",
        description="Crop-health scans — flag inaccurate ones (feeds the model QA dataset, audited) or review/correct.",
        list_path="/v1/admin/advisory/scans",
        id_keys=("scanId", "id"),
        columns=(
            ("scanId", "Scan", TEXT),
            ("createdAt", "Timestamp", DATE),
            ("farmerId", "Farmer", TEXT),
            ("photoUrl", "Photo", TEXT),
            ("confidence", "Confidence", NUM),
            ("lowConfidence", "Low conf.", BADGE),
        ),
        actions=(
            Action("flag", "Flag inaccurate", "POST", "/v1/admin/advisory/scans/{id}/flag",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger", audit_header=True),
            Action("review", "Review / correct", "PUT", "/v1/admin/farmers/{farmerId}/ai-scanner/scans/{id}/review",
                   fields=(
                       F("corrected_diagnosis", "Corrected diagnosis"),
                       F("corrected_treatment", "Corrected treatment", "textarea"),
                       F("notify_farmer", "Notify farmer (true/false)", "boolean"),
                   ), audit_header=True),
        ),
    ),
    Feature(
        key="climate_lookups",
        persona="platform",
        title="Climate Lookups (Prune)",
        description="Weather-data consumption log — prune individual entries (audited). Payload snapshots show exactly what the user saw.",
        list_path="/v1/admin/climate/lookups",
        id_keys=("id",),
        columns=(
            ("at", "Timestamp", DATE),
            ("userId", "User", TEXT),
            ("state", "State", TEXT),
            ("district", "District", TEXT),
            ("dataType", "Type", BADGE),
            ("source", "Source", TEXT),
        ),
        filters=(
            ("state", "State", (("maharashtra", "Maharashtra"), ("mp", "Madhya Pradesh"))),
            ("type", "Type", (("forecast", "Forecast"), ("advisory", "Advisory"), ("alert", "Alert"))),
        ),
        actions=(
            Action("delete", "Prune entry", "DELETE", "/v1/admin/climate/lookups/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="ai_analysis_runs",
        persona="platform",
        title="AI Analysis Runs (Prune)",
        description="Oversight of AI analysis runs — prune individual runs from the log (audited). The log is anonymized; no user identity is recorded.",
        list_path="/v1/admin/ai/analysis-runs",
        id_keys=("id",),
        columns=(
            ("id", "Run ID", TEXT),
            ("at", "Timestamp", DATE),
            ("module", "Analysis type", BADGE),
            ("model", "Model", TEXT),
            ("confidence", "Confidence", NUM),
            ("latencyMs", "Latency (ms)", NUM),
            ("fallbackUsed", "Failed", BADGE),
        ),
        filters=(
            ("module", "Module", (("mandi", "Mandi"), ("crop", "Crop"), ("weather", "Weather"))),
            ("failed", "Status", (("false", "Succeeded"), ("true", "Failed"))),
        ),
        actions=(
            Action("delete", "Prune run", "DELETE", "/v1/admin/ai/analysis-runs/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    # --------------------------------------------------------------- farmer
    Feature(
        key="cold_storages",
        persona="platform",
        title="Cold Storages",
        description="Cold-storage facilities — register and update facilities.",
        list_path="/v1/admin/cold-storages",
        id_keys=("id", "storageId"),
        columns=(
            ("id", "ID", TEXT),
            ("name", "Name", TEXT),
            ("facilityType", "Type", BADGE),
            ("district", "District", TEXT),
            ("availableMT", "Available (MT)", NUM),
            ("ratePerQuintalMonth", "Rate/q/month", MONEY),
        ),
        actions=(
            Action("create", "New facility", "POST", "/v1/admin/cold-storages",
                   fields=(
                       F("name", "Name", TEXT, True),
                       F("capacityMT", "Capacity (MT)", "number"),
                       F("monthlyRatePaise", "Monthly rate (paise)", "number"),
                   )),
            Action("update", "Edit", "PUT", "/v1/admin/cold-storages/{id}",
                   fields=(
                       F("name", "Name"),
                       F("capacityMT", "Capacity (MT)", "number"),
                       F("monthlyRatePaise", "Monthly rate (paise)", "number"),
                   )),
        ),
    ),
    Feature(
        key="mandi_rates",
        persona="farmer",
        title="Mandi Rates",
        description="Mandi price rates — publish overrides and approve or reject submitted rates.",
        list_path="/v1/admin/mandi/rates",
        id_keys=("rateId", "id"),
        columns=(
            ("rateId", "ID", TEXT),
            ("mandi", "Mandi", TEXT),
            ("crop", "Crop", TEXT),
            ("modalPrice", "Modal price", MONEY),
            ("status", "Status", BADGE),
            ("date", "Date", DATE),
        ),
        filters=(("status", "Status", (("pending", "Pending"), ("approved", "Approved"), ("rejected", "Rejected"))),),
        actions=(
            Action("create", "Publish rate", "POST", "/v1/admin/mandi/rates",
                   fields=(
                       F("mandi", "Mandi", TEXT, True),
                       F("crop", "Crop", TEXT, True),
                       F("modalPrice", "Modal price", "number", True),
                       F("district", "District"),
                       F("state", "State"),
                       F("overrideReason", "Override reason", "textarea"),
                   )),
            Action("approve", "Approve", "POST", "/v1/admin/mandi/rates/{id}/approve"),
            Action("reject", "Reject", "POST", "/v1/admin/mandi/rates/{id}/reject",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger"),
        ),
    ),
    Feature(
        key="soil_tests",
        persona="farmer",
        title="Soil Tests",
        description="Soil-test requests — upload lab results for a test.",
        list_path="/v1/admin/soil-tests",
        id_keys=("testId", "id"),
        columns=(
            ("testId", "ID", TEXT),
            ("farmer", "Farmer", TEXT),
            ("village", "Village", TEXT),
            ("status", "Status", BADGE),
            ("requestedAt", "Requested", DATE),
        ),
        actions=(
            Action("submit_results", "Submit results", "POST", "/v1/admin/soil-tests/{id}/results",
                   fields=(
                       F("resultUrl", "Result URL", TEXT, True),
                       F("ph", "pH", "number"),
                       F("nitrogen", "Nitrogen", "number"),
                       F("phosphorus", "Phosphorus", "number"),
                       F("potassium", "Potassium", "number"),
                       F("notes", "Notes", "textarea"),
                   )),
        ),
    ),
    # ------------------------------------------------------ agriMarketSeller
    Feature(
        key="marketplace_products",
        persona="agriMarketSeller",
        title="Products (Manage)",
        description="Marketplace products — edit details, pricing, stock and status.",
        list_path="/v1/admin/marketplace/products",
        id_keys=("productId", "id"),
        columns=(
            ("productId", "ID", TEXT),
            ("title", "Title", TEXT),
            ("category", "Category", BADGE),
            ("mrp", "MRP", MONEY),
            ("stock", "Stock", NUM),
            ("status", "Status", BADGE),
        ),
        actions=(
            Action("update", "Edit", "PUT", "/v1/admin/marketplace/products/{id}",
                   fields=(
                       F("title", "Title"),
                       F("category", "Category"),
                       F("mrp", "MRP (₹)", "number"),
                       F("discountedPrice", "Discounted price (₹)", "number"),
                       F("stock", "Stock", "number"),
                       F("unit", "Unit"),
                       F("status", "Status (live/delisted)", TEXT),
                       F("description", "Description", "textarea"),
                   )),
        ),
    ),
    Feature(
        key="marketplace_orders",
        persona="agriMarketSeller",
        title="Orders (Refunds)",
        description="Marketplace orders — issue full or partial refunds.",
        list_path="/v1/admin/marketplace/orders",
        id_keys=("orderId", "id"),
        columns=(
            ("orderId", "Order", TEXT),
            ("buyer", "Buyer", TEXT),
            ("seller", "Seller", TEXT),
            ("amount", "Amount", MONEY),
            ("paymentStatus", "Payment", BADGE),
            ("status", "Status", BADGE),
        ),
        actions=(
            Action("refund", "Refund", "POST", "/v1/admin/marketplace/orders/{id}/refund",
                   fields=(
                       F("amountPaise", "Amount (paise, empty = full)", "number"),
                       F("note", "Note", "textarea"),
                   ), confirm=True, tone="danger"),
            Action("force_cancel", "Force-cancel", "POST", "/v1/admin/marketplace/orders/{id}/cancel",
                   fields=(F("reason", "Reason (fraud/dispute)", "textarea", True),), reason_field="reason",
                   confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="ams_shops",
        persona="agriMarketSeller",
        title="Seller Shops (Moderate)",
        description="Agri Market Seller shop profiles — approve or suspend (suspended shops leave the public directory).",
        list_path="/v1/admin/ams/shops",
        id_keys=("id", "ownerUid"),
        columns=(
            ("shopName", "Shop", TEXT),
            ("ownerName", "Owner", TEXT),
            ("ownerPhone", "Mobile", TEXT),
            ("deliveryArea", "Delivery area", TEXT),
            ("status", "Status", BADGE),
        ),
        filters=(("status", "Status", (("active", "Active"), ("suspended", "Suspended"))),),
        actions=(
            Action("approve", "Approve", "PUT", "/v1/admin/ams/shops/{id}/status",
                   fields=(F("reason", "Note", "textarea"),),
                   body_constants={"status": "active"}, audit_header=True),
            Action("suspend", "Suspend", "PUT", "/v1/admin/ams/shops/{id}/status",
                   fields=(F("reason", "Reason", "textarea", True),),
                   body_constants={"status": "suspended"}, reason_field="reason", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    # ------------------------------------------------------------ transporter
    Feature(
        key="transport_bookings",
        persona="transporter",
        title="Transport Bookings",
        description="Trip bookings — update status (assign, cancel, complete…).",
        list_path="/v1/admin/transport/bookings",
        id_keys=("bookingId", "id"),
        columns=(
            ("bookingId", "Booking", TEXT),
            ("transporter", "Transporter", TEXT),
            ("route", "Route", TEXT),
            ("fare", "Fare", MONEY),
            ("status", "Status", BADGE),
            ("createdAt", "Booked", DATE),
        ),
        filters=(("status", "Status", (("requested", "Requested"), ("assigned", "Assigned"), ("in_transit", "In transit"), ("delivered", "Delivered"), ("cancelled", "Cancelled"))),),
        actions=(
            Action("update_status", "Update status", "PUT", "/v1/admin/transport/bookings/{id}/status",
                   fields=(
                       F("status", "New status", TEXT, True, "e.g. assigned / in_transit / delivered / cancelled"),
                       F("reason", "Reason", "textarea"),
                       F("driverName", "Driver name"),
                       F("driverPhone", "Driver phone"),
                       F("vehicleNo", "Vehicle no."),
                   ), reason_field="reason"),
        ),
    ),
    Feature(
        key="transport_vehicles",
        persona="transporter",
        title="Vehicles",
        description="Transporter vehicles — verify registered vehicles.",
        list_path="/v1/admin/transport/vehicles",
        id_keys=("vehicleId", "id"),
        columns=(
            ("vehicleId", "ID", TEXT),
            ("transporter", "Transporter", TEXT),
            ("vehicleNo", "Vehicle no.", TEXT),
            ("type", "Type", BADGE),
            ("verified", "Verified", BADGE),
        ),
        actions=(
            Action("verify", "Verify", "POST", "/v1/admin/transport/vehicles/{id}/verify"),
        ),
    ),
    # ---------------------------------------------------------- equipmentOwner
    Feature(
        key="equipment_owner_equipment",
        persona="equipmentOwner",
        title="My Equipment (Manage)",
        description="Equipment listings — add, edit, approve/verify, suspend/reject.",
        list_path="/v1/admin/equipment",
        id_keys=("id", "equipmentId"),
        columns=(
            ("id", "ID", TEXT),
            ("name", "Equipment", TEXT),
            ("type", "Type", BADGE),
            ("ownerId", "Owner", TEXT),
            ("location", "Location", TEXT),
            ("hourlyRate", "Rate/hr", MONEY),
            ("docStatus", "Status", BADGE),
            ("active", "Active", BADGE),
        ),
        filters=(("status", "Status", (("verified", "Live/verified"), ("pending", "Pending approval"), ("suspended", "Suspended"), ("rejected", "Rejected"))),),
        actions=(
            Action("create", "New listing", "POST", "/v1/admin/equipment",
                   fields=(
                       F("name", "Name", TEXT, True),
                       F("type", "Type (tractor/thresher/…)", TEXT, True),
                       F("capacity", "Capacity"),
                       F("location", "Location"),
                       F("hourlyRate", "Hourly rate (₹)", "number"),
                       F("ownerId", "Owner user ID"),
                   ), audit_header=True),
            Action("update", "Edit", "PUT", "/v1/admin/equipment/{id}",
                   fields=(
                       F("name", "Name"),
                       F("type", "Type"),
                       F("capacity", "Capacity"),
                       F("location", "Location"),
                       F("hourlyRate", "Hourly rate (₹)", "number"),
                       F("active", "Active (true/false)", "boolean"),
                   ), audit_header=True),
            Action("approve", "Approve (verify)", "PUT", "/v1/admin/equipment/{id}/verify",
                   fields=(F("notes", "Verification note", "textarea"),), audit_header=True),
            Action("suspend", "Suspend", "POST", "/v1/admin/equipment/{id}/suspend",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger", audit_header=True),
            Action("reject", "Reject", "POST", "/v1/admin/equipment/{id}/reject",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="equipment_owner_bookings",
        persona="equipmentOwner",
        title="Booking Requests (Manage)",
        description="Equipment booking requests — approve/decline, correct details, or force-cancel.",
        list_path="/v1/admin/equipment/bookings",
        id_keys=("id", "bookingId"),
        columns=(
            ("id", "Request", TEXT),
            ("createdAt", "Date", DATE),
            ("userId", "Farmer", TEXT),
            ("equipmentName", "Equipment", TEXT),
            ("date", "Slot date", DATE),
            ("slotName", "Slot", TEXT),
            ("status", "Status", BADGE),
        ),
        filters=(("status", "Status", (("pending", "Pending"), ("accepted", "Accepted"), ("rejected", "Declined"), ("cancelled", "Cancelled"))),),
        actions=(
            Action("approve", "Approve", "POST", "/v1/admin/equipment/bookings/{id}/approve",
                   fields=(F("reason", "Note", "textarea"),), audit_header=True),
            Action("decline", "Decline", "POST", "/v1/admin/equipment/bookings/{id}/decline",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger", audit_header=True),
            Action("update", "Edit", "PUT", "/v1/admin/equipment/bookings/{id}",
                   fields=(
                       F("date", "Slot date (YYYY-MM-DD)"),
                       F("rentRupees", "Rent (₹)", "number"),
                       F("status", "Status"),
                       F("notes", "Notes", "textarea"),
                   ), audit_header=True),
            Action("force_cancel", "Force-cancel", "DELETE", "/v1/admin/equipment/bookings/{id}",
                   fields=(F("reason", "Reason", "textarea", True),), confirm=True, tone="danger", audit_header=True),
        ),
    ),
    # ----------------------------------------------------------- farmLandlord
    Feature(
        key="farm_landlord_listings",
        persona="farmLandlord",
        title="Post Land Request (Manage)",
        description="Land listings — add, edit, moderate status (open/matched/leased/expired/suspend) and delete.",
        list_path="/v1/admin/land/listings",
        id_keys=("id", "listingId"),
        columns=(
            ("id", "ID", TEXT),
            ("village", "Village", TEXT),
            ("district", "District", TEXT),
            ("areaAcres", "Acres", NUM),
            ("expectedRentRupees", "Rent", MONEY),
            ("tenureMonths", "Tenure (mo)", NUM),
            ("status", "Status", BADGE),
        ),
        filters=(("status", "Status", (("open", "Open"), ("matched", "Matched"), ("leased", "Leased"), ("expired", "Expired"), ("suspended", "Suspended"))),),
        actions=(
            Action("create", "New listing", "POST", "/v1/admin/land/listings",
                   fields=(
                       F("village", "Village", TEXT, True),
                       F("district", "District", TEXT, True),
                       F("state", "State"),
                       F("areaAcres", "Area (acres)", "number", True),
                       F("expectedRentRupees", "Expected rent (₹)", "number", True),
                       F("tenureMonths", "Tenure (months)", "number"),
                       F("landlordId", "Landlord user ID"),
                   ), audit_header=True),
            Action("update", "Edit", "PUT", "/v1/admin/land/listings/{id}",
                   fields=(
                       F("village", "Village"),
                       F("district", "District"),
                       F("areaAcres", "Area (acres)", "number"),
                       F("expectedRentRupees", "Expected rent (₹)", "number"),
                       F("tenureMonths", "Tenure (months)", "number"),
                       F("status", "Status (open/matched/leased/expired/suspended)"),
                   ), audit_header=True),
            Action("moderate", "Set status", "POST", "/v1/admin/land/listings/{id}/status",
                   fields=(
                       F("status", "Status (open/matched/leased/expired/suspended/rejected)", TEXT, True),
                       F("reason", "Reason", "textarea"),
                   ), reason_field="reason", audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/land/listings/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="farm_landlord_lease_requests",
        persona="farmLandlord",
        title="Requirement Requests (Manage)",
        description="Lease/interest requests from farmers — accept/decline, correct or remove.",
        list_path="/v1/admin/land/lease-requests",
        id_keys=("id", "requestId"),
        columns=(
            ("id", "ID", TEXT),
            ("farmerName", "Requester", TEXT),
            ("durationMonths", "Tenure (mo)", NUM),
            ("offeredRentRupees", "Offered rent", MONEY),
            ("intendedCrop", "Intended crop", TEXT),
            ("status", "Status", BADGE),
        ),
        filters=(("status", "Status", (("pending", "Pending"), ("contacted", "Contacted"), ("accepted", "Accepted"), ("declined", "Declined"))),),
        actions=(
            Action("accept", "Accept", "POST", "/v1/admin/land/lease-requests/{id}/accept",
                   fields=(F("reason", "Note", "textarea"),), audit_header=True),
            Action("decline", "Decline", "POST", "/v1/admin/land/lease-requests/{id}/decline",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger", audit_header=True),
            Action("update", "Edit", "PUT", "/v1/admin/land/lease-requests/{id}",
                   fields=(
                       F("durationMonths", "Tenure (months)", "number"),
                       F("offeredRentRupees", "Offered rent (₹)", "number"),
                       F("intendedCrop", "Intended crop"),
                       F("status", "Status"),
                       F("notes", "Notes", "textarea"),
                   ), audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/land/lease-requests/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="farmer_crop_cycles",
        persona="farmer",
        title="Crop Cycles (Manage)",
        description="Farmer crop registrations (incl. AI-planned) — add, edit, delete.",
        list_path="/v1/admin/crop-cycles",
        id_keys=("id", "cycleId"),
        columns=(
            ("id", "ID", TEXT),
            ("userId", "Farmer", TEXT),
            ("crop", "Crop", TEXT),
            ("season", "Season", TEXT),
            ("areaAcres", "Acres", NUM),
            ("stage", "Stage", BADGE),
            ("fromPlanner", "AI-planned", BADGE),
        ),
        actions=(
            Action("create", "New crop cycle", "POST", "/v1/admin/crop-cycles",
                   fields=(
                       F("farmerId", "Farmer user ID", TEXT, True),
                       F("crop", "Crop", TEXT, True),
                       F("district", "District"),
                       F("season", "Season"),
                       F("areaAcres", "Area (acres)", "number"),
                       F("stage", "Stage (growing/harvested)"),
                   ), audit_header=True),
            Action("update", "Edit", "PUT", "/v1/admin/crop-cycles/{id}",
                   fields=(
                       F("crop", "Crop"),
                       F("areaAcres", "Area (acres)", "number"),
                       F("stage", "Stage (growing/harvested)"),
                       F("season", "Season"),
                       F("plannedDate", "Planned date (YYYY-MM-DD)"),
                       F("notes", "Notes", "textarea"),
                   ), audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/crop-cycles/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="farmer_disease_scans",
        persona="farmer",
        title="AI Doctor Scans (Moderate)",
        description="AI disease consultations — review/correct a diagnosis (notifies the farmer).",
        list_path="/v1/admin/advisory/scans",
        id_keys=("scanId", "id"),
        columns=(
            ("scanId", "Scan", TEXT),
            ("farmerId", "Farmer", TEXT),
            ("diagnosis", "Diagnosis", TEXT),
            ("confidence", "Confidence", NUM),
            ("lowConfidence", "Low conf.", BADGE),
            ("createdAt", "Date", DATE),
        ),
        actions=(
            Action("review", "Review / correct", "PUT", "/v1/admin/farmers/{farmerId}/ai-scanner/scans/{scanId}/review",
                   fields=(
                       F("corrected_diagnosis", "Corrected diagnosis"),
                       F("corrected_treatment", "Corrected treatment", "textarea"),
                       F("notify_farmer", "Notify farmer (true/false)", "boolean"),
                   ), audit_header=True),
        ),
    ),
    # -------------------------------------------------------- gurukulInstructor
    Feature(
        key="gurukul_courses",
        persona="gurukulInstructor",
        title="Courses (Manage)",
        description="Gurukul courses — add, edit, approve/reject, suspend and delete.",
        list_path="/v1/admin/gurukul/courses",
        id_keys=("id", "courseId"),
        columns=(
            ("id", "ID", TEXT),
            ("title", "Course", TEXT),
            ("instructorId", "Instructor", TEXT),
            ("category", "Category", BADGE),
            ("priceRupees", "Price", MONEY),
            ("enrollments", "Enrolled", NUM),
            ("status", "Status", BADGE),
        ),
        filters=(("status", "Status", (("published", "Published"), ("pending", "Pending approval"), ("draft", "Draft"), ("suspended", "Suspended"))),),
        actions=(
            Action("create", "New course", "POST", "/v1/admin/gurukul/courses",
                   fields=(
                       F("title", "Title", TEXT, True),
                       F("instructorId", "Instructor user ID"),
                       F("category", "Category"),
                       F("priceRupees", "Price (₹)", "number"),
                       F("description", "Description", "textarea"),
                   ), audit_header=True),
            Action("update", "Edit", "PUT", "/v1/admin/gurukul/courses/{id}",
                   fields=(
                       F("title", "Title"),
                       F("category", "Category"),
                       F("priceRupees", "Price (₹)", "number"),
                       F("status", "Status (draft/published)"),
                       F("description", "Description", "textarea"),
                   ), audit_header=True),
            Action("approve", "Approve", "POST", "/v1/admin/courses/{id}/review",
                   fields=(F("reason", "Note", "textarea"),),
                   body_constants={"action": "publish"}, audit_header=True),
            Action("reject", "Reject", "POST", "/v1/admin/courses/{id}/review",
                   fields=(F("reason", "Reason", "textarea", True),),
                   body_constants={"action": "reject"}, reason_field="reason", confirm=True, tone="danger", audit_header=True),
            Action("suspend", "Suspend", "POST", "/v1/admin/gurukul/courses/{id}/suspend",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger", audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/gurukul/courses/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="gurukul_batches",
        persona="gurukulInstructor",
        title="Batches (Manage)",
        description="Course batches — edit details/status or remove.",
        list_path="/v1/admin/gurukul/batches",
        id_keys=("id", "batchId"),
        columns=(
            ("id", "ID", TEXT),
            ("name", "Batch", TEXT),
            ("courseId", "Course", TEXT),
            ("instructorId", "Instructor", TEXT),
            ("studentsCount", "Students", NUM),
            ("startDate", "Start", DATE),
            ("status", "Status", BADGE),
        ),
        actions=(
            Action("update", "Edit", "PUT", "/v1/admin/gurukul/batches/{id}",
                   fields=(
                       F("name", "Batch name"),
                       F("status", "Status (active/completed/cancelled)"),
                       F("startDate", "Start date (YYYY-MM-DD)"),
                       F("notes", "Notes", "textarea"),
                   ), audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/gurukul/batches/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="gurukul_questions",
        persona="gurukulInstructor",
        title="Questions (Moderate)",
        description="Student questions across courses — answer/correct or remove.",
        list_path="/v1/admin/gurukul/questions",
        id_keys=("id",),
        id_template="{courseId}/{id}",
        columns=(
            ("createdAt", "Asked", DATE),
            ("studentId", "Student", TEXT),
            ("courseId", "Course", TEXT),
            ("questionText", "Question", TEXT),
            ("answered", "Answered", BADGE),
        ),
        actions=(
            Action("answer", "Answer / edit", "PUT", "/v1/admin/gurukul/questions/{courseId}/{id}",
                   fields=(
                       F("answer", "Answer", "textarea", True),
                       F("notes", "Note", "textarea"),
                   ), audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/gurukul/questions/{courseId}/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    # ------------------------------------------------------------- milkVendor
    Feature(
        key="milk_vendor_clients",
        persona="milkVendor",
        title="Clients (Manage)",
        description="Milk vendor clients — add, edit, pause/resume/deactivate and delete.",
        list_path="/v1/admin/milk-vendor/clients",
        id_keys=("id", "clientId"),
        columns=(
            ("id", "ID", TEXT),
            ("name", "Customer", TEXT),
            ("phone", "Mobile", TEXT),
            ("vendorId", "Vendor", TEXT),
            ("dailyQtyLitres", "Daily qty (L)", NUM),
            ("ratePaisaPerLitre", "Rate (₹/L)", MONEY),
            ("status", "Status", BADGE),
        ),
        filters=(("status", "Status", (("active", "Active"), ("paused", "Paused"), ("deactivated", "Deactivated"))),),
        actions=(
            Action("create", "New client", "POST", "/v1/admin/milk-vendor/clients",
                   fields=(
                       F("name", "Name", TEXT, True),
                       F("phone", "Mobile"),
                       F("vendorId", "Vendor user ID"),
                       F("dailyQtyLitres", "Daily qty (L)", "number"),
                       F("ratePaisaPerLitre", "Rate (paise/L)", "number"),
                       F("shift", "Shift (morning/evening)"),
                   ), audit_header=True),
            Action("update", "Edit", "PUT", "/v1/admin/milk-vendor/clients/{id}",
                   fields=(
                       F("name", "Name"),
                       F("phone", "Mobile"),
                       F("dailyQtyLitres", "Daily qty (L)", "number"),
                       F("ratePaisaPerLitre", "Rate (paise/L)", "number"),
                       F("shift", "Shift"),
                   ), audit_header=True),
            Action("set_status", "Set status", "POST", "/v1/admin/milk-vendor/clients/{id}/status",
                   fields=(
                       F("status", "Status (active/paused/deactivated)", TEXT, True),
                       F("reason", "Reason", "textarea"),
                   ), reason_field="reason", audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/milk-vendor/clients/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="milk_vendor_rates",
        persona="milkVendor",
        title="Milk & Rates (Manage)",
        description="Rate cards — add, edit and remove milk rate rules.",
        list_path="/v1/admin/milk-vendor/rates",
        id_keys=("id",),
        columns=(
            ("id", "ID", TEXT),
            ("vendorId", "Vendor", TEXT),
            ("milkType", "Milk type", BADGE),
            ("fatPercent", "Fat %", NUM),
            ("snfPercent", "SNF %", NUM),
            ("ratePaisaPerLitre", "Rate (₹/L)", MONEY),
            ("effectiveFrom", "Effective", DATE),
        ),
        actions=(
            Action("create", "New rate card", "POST", "/v1/admin/milk-vendor/rates",
                   fields=(
                       F("vendorId", "Vendor user ID"),
                       F("milkType", "Milk type (buffalo/cow)", TEXT, True),
                       F("fatPercent", "Fat %", "number"),
                       F("snfPercent", "SNF %", "number"),
                       F("ratePaisaPerLitre", "Rate (paise/L)", "number", True),
                       F("effectiveFrom", "Effective from (YYYY-MM-DD)"),
                   ), audit_header=True),
            Action("update", "Edit", "PUT", "/v1/admin/milk-vendor/rates/{id}",
                   fields=(
                       F("milkType", "Milk type"),
                       F("fatPercent", "Fat %", "number"),
                       F("snfPercent", "SNF %", "number"),
                       F("ratePaisaPerLitre", "Rate (paise/L)", "number"),
                       F("effectiveFrom", "Effective from"),
                   ), audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/milk-vendor/rates/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="milk_vendor_bills",
        persona="milkVendor",
        title="Bills (Moderate)",
        description="Vendor bills — audited cancellation only (billing amounts are never fabricated from superadmin).",
        list_path="/v1/admin/milk-vendor/bills",
        id_keys=("id", "billId"),
        columns=(
            ("id", "Bill no", TEXT),
            ("clientId", "Customer", TEXT),
            ("grossTotalPaisa", "Amount", MONEY),
            ("balancePaisa", "Balance", MONEY),
            ("status", "Status", BADGE),
            ("createdAt", "Issued", DATE),
        ),
        filters=(("status", "Status", (("shared", "Shared"), ("paid", "Paid"), ("cancelled", "Cancelled"))),),
        actions=(
            Action("cancel", "Cancel bill", "POST", "/v1/admin/milk-vendor/bills/{id}/cancel",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="milk_vendor_payments",
        persona="milkVendor",
        title="Payments (Moderate)",
        description="Customer payments / passbook entries — audited void only.",
        list_path="/v1/admin/milk-vendor/payments",
        id_keys=("id", "paymentId"),
        columns=(
            ("id", "ID", TEXT),
            ("clientId", "Customer", TEXT),
            ("amountPaisa", "Amount", MONEY),
            ("type", "Type", BADGE),
            ("status", "Status", BADGE),
            ("createdAt", "Date", DATE),
        ),
        actions=(
            Action("void", "Void payment", "POST", "/v1/admin/milk-vendor/payments/{id}/void",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="milk_vendor_deliveries",
        persona="milkVendor",
        title="Deliveries / Punches (Moderate)",
        description="Delivery punches — audited corrections or removal of wrong entries.",
        list_path="/v1/admin/milk-vendor/deliveries",
        id_keys=("id",),
        columns=(
            ("id", "ID", TEXT),
            ("deliveryDate", "Date", DATE),
            ("vendorId", "Vendor", TEXT),
            ("clientId", "Customer", TEXT),
            ("shift", "Shift", BADGE),
            ("quantityMilliLitres", "Qty (mL)", NUM),
            ("status", "Status", BADGE),
        ),
        actions=(
            Action("correct", "Correct", "PUT", "/v1/admin/milk-vendor/deliveries/{id}",
                   fields=(
                       F("quantityMilliLitres", "Qty (mL)", "number"),
                       F("fatPercent", "Fat %", "number"),
                       F("snfPercent", "SNF %", "number"),
                       F("status", "Status"),
                       F("notes", "Correction note", "textarea", True),
                   ), reason_field="notes", audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/milk-vendor/deliveries/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    # -------------------------------------------------------------- transporter
    Feature(
        key="transporter_vehicles",
        persona="transporter",
        title="Vehicles (Manage)",
        description="Transporter vehicles — add, edit, approve/verify, suspend and delete.",
        list_path="/v1/admin/transport/vehicles",
        id_keys=("id", "vehicleId"),
        columns=(
            ("id", "ID", TEXT),
            ("vehicleNo", "Vehicle no", TEXT),
            ("type", "Type", BADGE),
            ("ownerId", "Owner", TEXT),
            ("capacityTonnes", "Capacity (t)", NUM),
            ("docStatus", "Status", BADGE),
        ),
        filters=(("status", "Status", (("verified", "Verified"), ("pending", "Pending approval"), ("suspended", "Suspended"))),),
        actions=(
            Action("create", "New vehicle", "POST", "/v1/admin/transport/vehicles",
                   fields=(
                       F("vehicleNo", "Vehicle no", TEXT, True),
                       F("type", "Type", TEXT, True),
                       F("ownerId", "Owner user ID"),
                       F("capacityTonnes", "Capacity (tonnes)", "number"),
                   ), audit_header=True),
            Action("update", "Edit", "PUT", "/v1/admin/transport/vehicles/{id}",
                   fields=(
                       F("vehicleNo", "Vehicle no"),
                       F("type", "Type"),
                       F("capacityTonnes", "Capacity (tonnes)", "number"),
                       F("active", "Active (true/false)", "boolean"),
                   ), audit_header=True),
            Action("approve", "Approve (verify)", "POST", "/v1/admin/transport/vehicles/{id}/verify", audit_header=True),
            Action("suspend", "Suspend", "POST", "/v1/admin/transport/vehicles/{id}/suspend",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger", audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/transport/vehicles/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="transporter_drivers",
        persona="transporter",
        title="Drivers (Manage)",
        description="Team driver accounts — edit details/status or remove.",
        list_path="/v1/admin/transport/drivers",
        id_keys=("id", "uid"),
        columns=(
            ("id", "ID", TEXT),
            ("name", "Driver", TEXT),
            ("phone", "Mobile", TEXT),
            ("fleetOwnerId", "Fleet owner", TEXT),
            ("status", "Status", BADGE),
        ),
        actions=(
            Action("update", "Edit", "PUT", "/v1/admin/transport/drivers/{id}",
                   fields=(
                       F("name", "Name"),
                       F("phone", "Mobile"),
                       F("status", "Status (active/suspended)"),
                       F("licenceNo", "Licence no"),
                       F("notes", "Notes", "textarea"),
                   ), audit_header=True),
            Action("delete", "Remove", "DELETE", "/v1/admin/transport/drivers/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="transporter_load_board",
        persona="transporter",
        title="Load Board (Moderate)",
        description="Posted loads — moderate status (open/matched/fulfilled/expired/suspended).",
        list_path="/v1/admin/transport/load-board",
        id_keys=("id", "loadId"),
        columns=(
            ("id", "Load", TEXT),
            ("posterId", "Poster", TEXT),
            ("goods", "Goods", TEXT),
            ("targetFare", "Budget", MONEY),
            ("pickupDate", "Pickup", DATE),
            ("status", "Status", BADGE),
        ),
        filters=(("status", "Status", (("open", "Open"), ("matched", "Matched"), ("fulfilled", "Fulfilled"), ("expired", "Expired"))),),
        actions=(
            Action("moderate", "Set status", "POST", "/v1/admin/transport/load-board/{id}/status",
                   fields=(
                       F("status", "Status (open/matched/fulfilled/expired/suspended)", TEXT, True),
                       F("reason", "Reason", "textarea"),
                   ), reason_field="reason", audit_header=True),
        ),
    ),
    # ---------------------------------------------------------------- womenHub
    Feature(
        key="women_hub_income",
        persona="womenHub",
        title="Home Enterprise Income (Manage)",
        description="Income entries per enterprise per month — add, edit and delete.",
        list_path="/v1/admin/women-hub/income",
        id_keys=("id",),
        columns=(
            ("id", "ID", TEXT),
            ("ownerUid", "User", TEXT),
            ("enterpriseName", "Enterprise", TEXT),
            ("category", "Category", BADGE),
            ("month", "Month", TEXT),
            ("revenuePaisa", "Income", MONEY),
            ("profitPaisa", "Profit", MONEY),
        ),
        actions=(
            Action("create", "New entry", "POST", "/v1/admin/women-hub/income",
                   fields=(
                       F("ownerUid", "User ID"),
                       F("enterpriseName", "Enterprise", TEXT, True),
                       F("category", "Category"),
                       F("month", "Month (YYYY-MM)", TEXT, True),
                       F("revenuePaisa", "Revenue (paise)", "number"),
                       F("costPaisa", "Cost (paise)", "number"),
                       F("note", "Note", "textarea"),
                   ), audit_header=True),
            Action("update", "Edit", "PUT", "/v1/admin/women-hub/income/{id}",
                   fields=(
                       F("enterpriseName", "Enterprise"),
                       F("month", "Month (YYYY-MM)"),
                       F("revenuePaisa", "Revenue (paise)", "number"),
                       F("costPaisa", "Cost (paise)", "number"),
                       F("note", "Note", "textarea"),
                   ), audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/women-hub/income/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="women_hub_gardens",
        persona="womenHub",
        title="Kitchen Gardens (Manage)",
        description="Garden plans/crops — add, edit stage (sowing→…→harvest) and delete.",
        list_path="/v1/admin/women-hub/gardens",
        id_keys=("id",),
        columns=(
            ("id", "ID", TEXT),
            ("ownerUid", "User", TEXT),
            ("name", "Item", TEXT),
            ("planCategory", "Garden", TEXT),
            ("season", "Season", TEXT),
            ("sownOn", "Planted", DATE),
            ("stage", "Stage", BADGE),
        ),
        filters=(("stage", "Stage", (("sowing", "Sowing"), ("sprout", "Sprout"), ("vegetative", "Vegetative"), ("flowering", "Flowering"), ("harvest", "Harvest"))),),
        actions=(
            Action("create", "New crop", "POST", "/v1/admin/women-hub/gardens",
                   fields=(
                       F("name", "Item name", TEXT, True),
                       F("ownerUid", "User ID"),
                       F("planCategory", "Garden category"),
                       F("season", "Season"),
                       F("sownOn", "Planted on (YYYY-MM-DD)"),
                       F("stage", "Stage (sowing/sprout/vegetative/flowering/harvest)"),
                   ), audit_header=True),
            Action("update", "Edit", "PUT", "/v1/admin/women-hub/gardens/{id}",
                   fields=(
                       F("name", "Item name"),
                       F("stage", "Stage (sowing/sprout/vegetative/flowering/harvest)"),
                       F("season", "Season"),
                       F("sownOn", "Planted on"),
                       F("areaSqFt", "Area (sq ft)", "number"),
                   ), audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/women-hub/gardens/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="women_hub_ledgers",
        persona="womenHub",
        title="Business Ledgers (Manage)",
        description="Khata customers and records — add customers and sale/payment records.",
        list_path="/v1/admin/women-hub/ledgers",
        id_keys=("id",),
        columns=(
            ("id", "ID", TEXT),
            ("customer", "Customer", TEXT),
            ("businessId", "Business", TEXT),
            ("incomePaisa", "Income", MONEY),
            ("expensePaisa", "Expense", MONEY),
            ("profitPaisa", "P&L", MONEY),
            ("remainingPaisa", "Remaining", MONEY),
        ),
        actions=(
            Action("create", "New customer", "POST", "/v1/admin/women-hub/ledgers/customers",
                   fields=(
                       F("name", "Customer name", TEXT, True),
                       F("businessId", "Business ID"),
                       F("ownerUid", "Owner user ID"),
                   ), audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/women-hub/ledgers/customers/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="land_leases",
        persona="farmLandlord",
        title="Land Leases",
        description="Land lease agreements — terminate a lease with a recorded reason.",
        list_path="/v1/admin/land/leases",
        id_keys=("leaseId", "id"),
        columns=(
            ("leaseId", "Lease", TEXT),
            ("listing", "Listing", TEXT),
            ("landlord", "Landlord", TEXT),
            ("tenant", "Tenant", TEXT),
            ("rent", "Rent", MONEY),
            ("status", "Status", BADGE),
        ),
        actions=(
            Action("terminate", "Terminate", "POST", "/v1/admin/land/leases/{id}/terminate",
                   fields=(
                       F("reason", "Reason", "textarea", True),
                       F("terminationDate", "Termination date (ISO)", TEXT),
                   ), reason_field="reason", confirm=True, tone="danger"),
        ),
    ),
    # ------------------------------------------------------------- agriVyapari
    Feature(
        key="vyapari_requirements",
        persona="agriVyapari",
        title="Post Requirement (Manage)",
        description="Vyapari/buyer requirements — list, add, edit, approve/reject and delete.",
        list_path="/v1/admin/vyapari/requirements",
        id_keys=("id", "reqId"),
        columns=(
            ("id", "ID", TEXT),
            ("crop", "Crop", TEXT),
            ("quantity", "Qty", NUM),
            ("unit", "Unit", TEXT),
            ("maxPrice", "Budget", MONEY),
            ("district", "Region", TEXT),
            ("status", "Status", BADGE),
            ("responses", "Responses", NUM),
        ),
        filters=(("status", "Status", (("open", "Open"), ("applicationsReceived", "Applications received"), ("paused", "Paused"), ("fulfilled", "Fulfilled"), ("rejected", "Rejected"))),),
        actions=(
            Action("create", "New requirement", "POST", "/v1/admin/vyapari/requirements",
                   fields=(
                       F("crop", "Crop", TEXT, True),
                       F("quantity", "Quantity", "number", True),
                       F("unit", "Unit"),
                       F("maxPrice", "Budget (₹)", "number"),
                       F("district", "District/region"),
                       F("deliveryLocation", "Delivery location"),
                       F("neededBy", "Needed by (YYYY-MM-DD)"),
                       F("notes", "Notes", "textarea"),
                   ), audit_header=True),
            Action("update", "Edit", "PUT", "/v1/admin/vyapari/requirements/{id}",
                   fields=(
                       F("crop", "Crop"),
                       F("quantity", "Quantity", "number"),
                       F("maxPrice", "Budget (₹)", "number"),
                       F("district", "District/region"),
                       F("deliveryLocation", "Delivery location"),
                       F("neededBy", "Needed by (YYYY-MM-DD)"),
                       F("status", "Status"),
                       F("notes", "Notes", "textarea"),
                   ), audit_header=True),
            Action("approve", "Approve", "POST", "/v1/admin/vyapari/requirements/{id}/approve",
                   fields=(F("reason", "Reason", "textarea"),), reason_field="reason", audit_header=True),
            Action("reject", "Reject", "POST", "/v1/admin/vyapari/requirements/{id}/reject",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger", audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/vyapari/requirements/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="vyapari_searches",
        persona="agriVyapari",
        title="Find Produce (Searches)",
        description="Produce-search log from the market browse flow — review, add or remove entries.",
        list_path="/v1/admin/vyapari/produce-searches",
        id_keys=("id",),
        columns=(
            ("at", "Timestamp", DATE),
            ("searcherName", "Vyapari", TEXT),
            ("crop", "Crop/commodity", TEXT),
            ("state", "Region", TEXT),
            ("minQty", "Min qty", NUM),
            ("resultCount", "Results", NUM),
        ),
        filters=(("zeroResult", "Results", (("false", "Has results"), ("true", "Zero results"))),),
        actions=(
            Action("create", "Add entry", "POST", "/v1/admin/vyapari/produce-searches",
                   fields=(
                       F("crop", "Crop", TEXT, True),
                       F("state", "Region"),
                       F("minQty", "Min qty", "number"),
                       F("resultCount", "Result count", "number"),
                       F("searcherName", "Searcher name"),
                   ), audit_header=True),
            Action("delete", "Delete", "DELETE", "/v1/admin/vyapari/produce-searches/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="vyapari_connections",
        persona="agriVyapari",
        title="My Connections",
        description="Follow relationships between users — remove invalid connections.",
        list_path="/v1/admin/vyapari/connections",
        id_keys=("id",),
        id_template="{followerId}/{id}",
        columns=(
            ("followerName", "Vyapari", TEXT),
            ("followerPersona", "Persona", BADGE),
            ("targetName", "Counterpart", TEXT),
            ("targetPersona", "CP persona", BADGE),
            ("connectedAt", "Connected", DATE),
        ),
        filters=(("persona", "Counterpart persona", (("farmer", "Farmer"), ("transporter", "Transporter"), ("seller", "Seller"), ("broker", "Vyapari"))),),
        actions=(
            Action("delete", "Remove", "DELETE", "/v1/admin/vyapari/connections/{followerId}/{id}", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="lots",
        persona="agriVyapari",
        title="Trade Lots",
        description="Produce lots — moderate and update lot status.",
        list_path="/v1/admin/lots",
        id_keys=("lotId", "id"),
        columns=(
            ("lotId", "Lot", TEXT),
            ("crop", "Crop", TEXT),
            ("seller", "Seller", TEXT),
            ("quantity", "Qty (q)", NUM),
            ("price", "Ask price", MONEY),
            ("status", "Status", BADGE),
        ),
        actions=(
            Action("approve", "Approve", "POST", "/v1/admin/market/lots/{id}/moderate",
                   fields=(F("reason", "Note", "textarea"),),
                   body_constants={"action": "approve"}, audit_header=True),
            Action("reject", "Reject", "POST", "/v1/admin/market/lots/{id}/moderate",
                   fields=(F("reason", "Reason", "textarea", True),),
                   body_constants={"action": "reject"}, reason_field="reason", confirm=True, tone="danger", audit_header=True),
            Action("update_status", "Update status", "PUT", "/v1/admin/lots/{id}/status",
                   fields=(
                       F("status", "New status", TEXT, True, "e.g. open / sold / cancelled"),
                       F("note", "Note", "textarea"),
                   ), reason_field="note"),
        ),
    ),
    Feature(
        key="disputes",
        persona="agriVyapari",
        title="Disputes",
        description="Trade disputes — resolve or settle with fund release terms.",
        list_path="/v1/admin/disputes",
        id_keys=("disputeId", "id"),
        columns=(
            ("disputeId", "Dispute", TEXT),
            ("lot", "Lot", TEXT),
            ("raisedBy", "Raised by", TEXT),
            ("amount", "Amount", MONEY),
            ("status", "Status", BADGE),
            ("createdAt", "Opened", DATE),
        ),
        actions=(
            Action("resolve", "Resolve", "POST", "/v1/admin/disputes/{id}/resolve",
                   fields=(
                       F("resolution", "Resolution summary", "textarea", True),
                       F("releaseTo", "Release funds to", TEXT),
                       F("refundAmountPaise", "Refund (paise)", "number"),
                       F("penaltyPaise", "Penalty (paise)", "number"),
                   ), reason_field="resolution"),
            Action("settle", "Settle", "POST", "/v1/admin/disputes/{id}/settlement",
                   fields=(
                       F("releaseTo", "Release funds to", TEXT, True),
                       F("split", "Split (JSON)", "textarea"),
                       F("resolutionNotes", "Settlement notes", "textarea"),
                   ), reason_field="resolutionNotes", confirm=True),
        ),
    ),
    Feature(
        key="settlements",
        persona="agriVyapari",
        title="Settlements",
        description="Trader settlements — mark settlements as paid with a payment reference.",
        list_path="/v1/admin/settlements",
        id_keys=("settlementId", "id"),
        columns=(
            ("settlementId", "Settlement", TEXT),
            ("party", "Party", TEXT),
            ("amount", "Amount", MONEY),
            ("status", "Status", BADGE),
            ("period", "Period", TEXT),
        ),
        actions=(
            Action("mark_paid", "Mark paid", "POST", "/v1/admin/settlements/{id}/mark-paid",
                   fields=(F("paymentRef", "Payment reference", TEXT, True),)),
        ),
    ),
    # ------------------------------------------------------------- milkVendor
    Feature(
        key="livestock_vets",
        persona="milkVendor",
        title="Vets",
        description="Livestock vets — verify or reject vet registrations.",
        list_path="/v1/admin/livestock/vets",
        id_keys=("vetId", "id"),
        columns=(
            ("name", "Name", TEXT),
            ("credentialStatus", "Credentials", BADGE),
            ("clinicAddress", "Clinic", TEXT),
            ("experienceYears", "Exp (yrs)", NUM),
            ("consultationFeeRupees", "Fee", MONEY),
        ),
        actions=(
            Action("verify", "Verify", "POST", "/v1/admin/livestock/vets/{id}/verify"),
            Action("reject", "Reject", "POST", "/v1/admin/livestock/vets/{id}/reject", confirm=True, tone="danger"),
        ),
    ),
    Feature(
        key="livestock_orders",
        persona="milkVendor",
        title="Livestock Orders",
        description="Livestock and dairy produce orders.",
        list_path="/v1/admin/livestock/orders",
        id_keys=("orderId", "id"),
        columns=(
            ("orderId", "Order", TEXT),
            ("buyer", "Buyer", TEXT),
            ("item", "Item", TEXT),
            ("amount", "Amount", MONEY),
            ("status", "Status", BADGE),
        ),
        actions=(),
    ),
    # -------------------------------------------------------- gurukulInstructor
    Feature(
        key="courses_queue",
        persona="gurukulInstructor",
        title="Courses",
        description="Gurukul courses — review, approve/reject and feature courses.",
        list_path="/v1/admin/courses/queue",
        id_keys=("courseId", "id"),
        columns=(
            ("courseId", "ID", TEXT),
            ("title", "Title", TEXT),
            ("instructor", "Instructor", TEXT),
            ("status", "Status", BADGE),
            ("featured", "Featured", BADGE),
        ),
        actions=(
            Action("review_approve", "Approve", "POST", "/v1/admin/courses/{id}/review",
                   fields=(F("reason", "Note", "textarea"),),
                   body_constants={"action": "publish"}),
            Action("review_reject", "Reject", "POST", "/v1/admin/courses/{id}/review",
                   fields=(F("reason", "Reason", "textarea", True),),
                   body_constants={"action": "reject"}, reason_field="reason", confirm=True, tone="danger"),
            Action("feature", "Toggle featured", "POST", "/v1/admin/courses/{id}/feature",
                   fields=(F("isFeatured", "Featured (true/false)", "boolean", True),)),
        ),
    ),
    Feature(
        key="workshops",
        persona="gurukulInstructor",
        title="Workshops",
        description="Workshops — update status or mark featured.",
        list_path="/v1/admin/content/workshops",
        id_keys=("workshopId", "id"),
        columns=(
            ("id", "ID", TEXT),
            ("certificateTitle", "Title", TEXT),
            ("institution", "Institution", TEXT),
            ("instructor", "Instructor", TEXT),
            ("batchDate", "Batch date", DATE),
            ("enrolledCount", "Enrolled", NUM),
            ("feeRupees", "Fee", MONEY),
        ),
        actions=(
            Action("update", "Edit", "PUT", "/v1/admin/content/workshops/{id}",
                   fields=(
                       F("status", "Status", TEXT),
                       F("featured", "Featured (true/false)", "boolean"),
                   )),
        ),
    ),
    # ---------------------------------------------- admin surface batch (G8–G17)
    Feature(
        key="insurance_claims",
        persona="farmer",
        title="Insurance Claims (Desk)",
        description="PMFBY/RWBCIS claim desk — review intimated claims and assign field surveyors.",
        list_path="/v1/admin/claims",
        id_keys=("claimId", "id"),
        columns=(
            ("id", "Claim", TEXT),
            ("userId", "Farmer", TEXT),
            ("schemeName", "Scheme", TEXT),
            ("crop", "Crop", TEXT),
            ("status", "Status", BADGE),
            ("createdAt", "Intimated", TEXT),
        ),
        actions=(
            Action("assign_surveyor", "Assign surveyor", "POST", "/v1/admin/claims/{id}/assign-surveyor",
                   fields=(
                       F("surveyorName", "Surveyor name", TEXT, True),
                       F("surveyorPhone", "Surveyor phone", TEXT, True),
                       F("visitDate", "Visit date (YYYY-MM-DD)", TEXT, True),
                       F("notes", "Notes", "textarea"),
                   ), audit_header=True),
        ),
    ),
    Feature(
        key="finance_loans",
        persona="farmer",
        title="Loan Applications (Underwriting)",
        description="KCC/input-loan underwriting queue — advance application status with a note.",
        list_path="/v1/admin/finance/loans",
        id_keys=("applicationId", "id"),
        columns=(
            ("applicationId", "Application", TEXT),
            ("userId", "Applicant", TEXT),
            ("loanType", "Type", TEXT),
            ("amountRupees", "Amount", MONEY),
            ("status", "Status", BADGE),
            ("createdAt", "Applied", TEXT),
        ),
        actions=(
            Action("update_status", "Update status", "PUT", "/v1/admin/finance/loans/{id}/status",
                   fields=(
                       F("status", "New status (submitted/underReview/infoRequested/approved/rejected/disbursed/cancelled)", TEXT, True),
                       F("note", "Note", "textarea"),
                   ), audit_header=True),
        ),
    ),
    Feature(
        key="finance_accounts",
        persona="farmer",
        title="Bank Accounts (Penny-drop)",
        description="Farmer bank accounts — manually override-verify a failed penny-drop.",
        list_path="/v1/admin/finance/accounts",
        id_keys=("accountId", "id"),
        columns=(
            ("id", "Account", TEXT),
            ("userId", "Owner", TEXT),
            ("bankName", "Bank", TEXT),
            ("accountNumberMasked", "Account", TEXT),
            ("verificationStatus", "Verification", BADGE),
        ),
        actions=(
            Action("override_verify", "Override-verify", "POST", "/v1/admin/finance/accounts/{id}/override-verify",
                   fields=(F("amountPaise", "Penny-drop amount (paise, optional)", "number"),),
                   confirm=True, audit_header=True),
        ),
    ),
    Feature(
        key="escrow_holdings",
        persona="agriVyapari",
        title="Escrow Holdings (Monitor)",
        description="Live escrow balances across purchases — read-only monitoring (SOP-07).",
        list_path="/v1/admin/escrow/holdings",
        id_keys=("id", "purchaseId"),
        columns=(
            ("purchaseId", "Purchase", TEXT),
            ("buyerId", "Buyer", TEXT),
            ("farmerId", "Farmer", TEXT),
            ("amountPaise", "Held", MONEY),
            ("status", "Status", BADGE),
        ),
        actions=(),
    ),
    Feature(
        key="procurements",
        persona="agriVyapari",
        title="Procurements (Weighbridge Audit)",
        description="Procurement records with weighbridge/quality slips — read-only audit (SOP-05).",
        list_path="/v1/admin/procurements",
        id_keys=("id", "procurementId"),
        columns=(
            ("id", "Procurement", TEXT),
            ("vyapariId", "Vyapari", TEXT),
            ("farmerId", "Farmer", TEXT),
            ("crop", "Crop", TEXT),
            ("quantityQuintals", "Qty (q)", NUM),
            ("status", "Status", BADGE),
        ),
        actions=(),
    ),
    Feature(
        key="settlement_holds",
        persona="agriVyapari",
        title="Settlement Holds (Release)",
        description="Held settlement lines — release or reject with an audited reason.",
        list_path="/v1/settlements/holds",
        id_keys=("id", "lineId"),
        columns=(
            ("id", "Line", TEXT),
            ("payeeId", "Payee", TEXT),
            ("amountPaise", "Amount", MONEY),
            ("heldReason", "Held reason", TEXT),
            ("createdAt", "Held since", TEXT),
        ),
        actions=(
            Action("release", "Release", "POST", "/v1/settlements/holds/{id}/release",
                   fields=(F("reason", "Note", "textarea"),), audit_header=True),
            Action("reject", "Reject", "POST", "/v1/settlements/holds/{id}/reject",
                   fields=(F("reason", "Reason", "textarea", True),), reason_field="reason", confirm=True, tone="danger", audit_header=True),
        ),
    ),
    Feature(
        key="pickup_agents",
        persona="transporter",
        title="Pickup Agents (Manage)",
        description="First-mile pickup agents — add and edit coverage areas and vehicles.",
        list_path="/v1/admin/pickup-agents",
        id_keys=("id", "agentId"),
        columns=(
            ("name", "Agent", TEXT),
            ("phone", "Phone", TEXT),
            ("vehicleType", "Vehicle", TEXT),
            ("vehicleNumber", "Reg. no", TEXT),
            ("active", "Active", BADGE),
        ),
        actions=(
            Action("create", "New agent", "POST", "/v1/admin/pickup-agents",
                   fields=(
                       F("name", "Name", TEXT, True),
                       F("phone", "Phone", TEXT, True),
                       F("vehicleType", "Vehicle type", TEXT, True),
                       F("vehicleNumber", "Vehicle number", TEXT, True),
                   ), audit_header=True),
            Action("update", "Edit", "PATCH", "/v1/admin/pickup-agents/{id}",
                   fields=(
                       F("name", "Name", TEXT),
                       F("phone", "Phone", TEXT),
                       F("active", "Active (true/false)", "boolean"),
                   ), audit_header=True),
        ),
    ),
    Feature(
        key="equipment_damage_claims",
        persona="equipmentOwner",
        title="Damage Claims (Oversight)",
        description="Equipment damage claims joined to bookings — read-only oversight (SOP-09).",
        list_path="/v1/admin/equipment/damage-claims",
        id_keys=("id", "claimId"),
        columns=(
            ("id", "Claim", TEXT),
            ("equipmentName", "Machine", TEXT),
            ("farmerName", "Farmer", TEXT),
            ("estimatedCostPaise", "Estimate", MONEY),
            ("status", "Status", BADGE),
            ("createdAt", "Filed", TEXT),
        ),
        actions=(),
    ),
)

FEATURES_BY_KEY = {f.key: f for f in FEATURES}
ACTIONS_BY_KEY = {(f.key, a.key): a for f in FEATURES for a in f.actions}


def _feature_or_404(key: str) -> Feature:
    feature = FEATURES_BY_KEY.get(key)
    if feature is None:
        raise HTTPException(status_code=404, detail=f"unknown feature '{key}'")
    return feature


def _serialize_action(a: Action) -> dict:
    return {
        "key": a.key,
        "label": a.label,
        "path": a.path,
        "fields": [f.__dict__ for f in a.fields],
        "confirm": a.confirm,
        "tone": a.tone,
        "creates": "{id}" not in a.path,
        "auditHeader": a.audit_header,
    }


def _serialize_filter(f) -> dict:
    kind = f[3] if len(f) > 3 else "select"
    field = f[4] if len(f) > 4 else None
    return {
        "param": f[0],
        "label": f[1],
        "kind": kind,
        "field": field,
        "options": [{"value": v, "label": o} for v, o in f[2]],
    }


def _serialize_feature(f: Feature) -> dict:
    return {
        "key": f.key,
        "persona": f.persona,
        "title": f.title,
        "description": f.description,
        "idKeys": list(f.id_keys),
        "idTemplate": f.id_template,
        "columns": [{"key": k, "label": l, "kind": kind} for k, l, kind in f.columns],
        "filters": [_serialize_filter(flt) for flt in f.filters],
        "search": f.search,
        "actions": [_serialize_action(a) for a in f.actions],
    }


class ActionIn(BaseModel):
    targetId: str | None = None
    fields: dict[str, object] = {}
    reason: str = ""
    pathParams: dict[str, str] = {}  # extra {placeholder} values, e.g. farmerId/scanId


def _coerce(kind: str, value):
    if kind == "boolean":
        if isinstance(value, bool):
            return value
        return str(value).strip().lower() in ("true", "1", "yes", "on")
    if kind == "number":
        if value == "" or value is None:
            return None
        num = float(value)
        return int(num) if num.is_integer() else num
    return value


def _extract_rows(payload) -> tuple[list, int | None]:
    """Upstream lists are {data, total} or a bare array."""
    if isinstance(payload, list):
        return payload, len(payload)
    if isinstance(payload, dict):
        rows = payload.get("data") or payload.get("items") or []
        total = payload.get("total")
        return ([r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []), total
    return [], None


@router.get("/catalog")
async def catalog():
    return {"features": [_serialize_feature(f) for f in FEATURES]}


@router.get("/{feature_key}/rows")
async def rows(request: Request, feature_key: str, page: int = 1, pageSize: int = 50, status: str = ""):
    feature = _feature_or_404(feature_key)
    client = get_http(request)
    headers = pass_through_headers(request)
    params: dict = {"pageSize": 100}
    if status:
        params["status"] = status
    merged: list = []
    current = 1
    try:
        # Page through the whole list so search/filters cover the full dataset.
        while current <= 20:
            resp = await client.request("GET", feature.list_path, headers=headers, params={**params, "page": current})
            if resp.status_code >= 400:
                raise _relay_upstream_error(resp)
            try:
                payload = resp.json()
            except Exception:
                raise HTTPException(status_code=502, detail="upstream returned a malformed response")
            if isinstance(payload, dict) and isinstance(payload.get("error"), dict):
                code = payload["error"].get("code", "UPSTREAM_ERROR")
                status_code = 401 if code in ("UNAUTHORIZED", "TOKEN_EXPIRED") else 502
                raise HTTPException(status_code=status_code, detail=payload["error"].get("message", code))
            data, total = _extract_rows(payload)
            merged.extend(data)
            if not data or (total is not None and len(merged) >= total) or len(data) < 100:
                break
            current += 1
    except HTTPException:
        raise
    except Exception as exc:
        raise _transport_error(exc)
    return {"rows": merged, "total": len(merged), "page": 1, "pageSize": len(merged) or 1}


@router.get("/gurukul/course-detail")
async def gurukul_course_detail(request: Request, courseId: str = ""):
    """Per-course drill-down for the Gurukul Courses tab: the users enrolled in
    one course (progress/completion) merged with their certificate state.
    Read-only — verification actions live on the gurukul_certificates feature."""
    cid = courseId.strip()
    if not cid:
        raise HTTPException(status_code=422, detail="courseId is required")
    client = get_http(request)
    headers = pass_through_headers(request)
    try:
        courses_resp, enroll_resp, certs_resp = await asyncio.gather(
            client.request("GET", "/v1/admin/gurukul/courses", headers=headers, params={"page": 1, "pageSize": 200}),
            client.request("GET", "/v1/admin/gurukul/enrollments", headers=headers, params={"course": cid, "page": 1, "pageSize": 200}),
            client.request("GET", "/v1/admin/gurukul/certificates", headers=headers, params={"page": 1, "pageSize": 200}),
        )
    except Exception as exc:
        raise _transport_error(exc)
    for resp in (courses_resp, enroll_resp, certs_resp):
        if resp.status_code >= 400:
            raise _relay_upstream_error(resp)
    try:
        courses, _ = _extract_rows(courses_resp.json())
        enrollments, _ = _extract_rows(enroll_resp.json())
        certs, _ = _extract_rows(certs_resp.json())
    except Exception:
        raise HTTPException(status_code=502, detail="upstream returned a malformed response")

    course = next((c for c in courses if str(c.get("id") or c.get("courseId") or "") == cid), None)
    if course is None:
        raise HTTPException(status_code=404, detail=f"course '{cid}' not found")

    # Certificates keyed by enrollment id, falling back to learner id — the
    # upstream enrollments and certificates views derive ids differently. The
    # user fallback only applies when the learner has a single enrollment in
    # this course, so the certificate is never pinned to the wrong row.
    certs_by_enrollment: dict[str, dict] = {}
    certs_by_user: dict[str, dict] = {}
    for c in certs:
        if str(c.get("courseId") or "") != cid:
            continue
        eid = str(c.get("enrollmentId") or c.get("id") or "")
        if eid:
            certs_by_enrollment[eid] = c
        uid = str(c.get("userId") or "")
        if uid:
            certs_by_user[uid] = c

    enrollments = [e for e in enrollments if str(e.get("courseId") or "") == cid]
    enrollments_by_user: dict[str, int] = {}
    for e in enrollments:
        uid = str(e.get("userId") or "")
        if uid:
            enrollments_by_user[uid] = enrollments_by_user.get(uid, 0) + 1

    users = []
    for e in enrollments:
        eid = str(e.get("id") or e.get("purchaseId") or "")
        uid = str(e.get("userId") or "")
        cert = certs_by_enrollment.get(eid)
        if cert is None and enrollments_by_user.get(uid) == 1:
            cert = certs_by_user.get(uid)
        if cert is None:
            cert = {}
        is_completed = bool(e.get("isCompleted"))
        progress = e.get("progressPercent") or 0
        users.append({
            "enrollmentId": eid,
            "userId": e.get("userId") or "",
            "learnerName": cert.get("studentName") or e.get("learnerName") or "",
            "accountName": cert.get("accountName") or e.get("learnerName") or "",
            "phone": cert.get("studentPhone") or "",
            "village": cert.get("village") or "",
            "district": cert.get("district") or "",
            "state": cert.get("state") or "",
            "enrolledAt": e.get("createdAt") or "",
            "progressPercent": progress,
            "learningStatus": "completed" if is_completed else (e.get("learningStatus") or ("inProgress" if progress else "notStarted")),
            "isCompleted": is_completed,
            "completedAt": e.get("completedAt") or cert.get("completedAt") or "",
            "certificateStatus": cert.get("certificateStatus") or "none",
            "certificateId": cert.get("certificateId") or "",
            "certificateRequestedAt": cert.get("certificateRequestedAt") or "",
            "certificateIssuedAt": cert.get("certificateIssuedAt") or "",
            "certificateRejection": cert.get("certificateRejection") or None,
        })
    users.sort(key=lambda u: str(u.get("enrolledAt", "")), reverse=True)

    def _count(pred) -> int:
        return sum(1 for u in users if pred(u))

    zero_progress = ("0", "0.0", 0, 0.0)
    summary = {
        "enrolled": len(users),
        "completed": _count(lambda u: u["isCompleted"]),
        "inProgress": _count(lambda u: not u["isCompleted"] and u["progressPercent"] not in zero_progress),
        "notStarted": _count(lambda u: not u["isCompleted"] and u["progressPercent"] in zero_progress),
        "awaitingInstructor": _count(lambda u: u["certificateStatus"] == "awaiting_instructor"),
        "pendingVerification": _count(lambda u: u["certificateStatus"] == "pending_admin"),
        "approved": _count(lambda u: u["certificateStatus"] == "approved"),
        "rejected": _count(lambda u: u["certificateStatus"] == "rejected"),
    }
    cert_states = ("awaitingInstructor", "pendingVerification", "approved", "rejected")
    summary["noCertificate"] = summary["enrolled"] - sum(summary[k] for k in cert_states)

    course_out = {
        k: course[k]
        for k in ("id", "courseId", "title", "certificateTitle", "instructorId", "instructorName",
                  "category", "language", "priceRupees", "status", "reviewStatus", "createdAt")
        if course.get(k) is not None
    }
    return {"course": course_out, "summary": summary, "users": users}


@router.get("/gurukul/certificate-view")
async def gurukul_certificate_view(request: Request, certificateId: str = ""):
    """Read-only view of the certificate payload the learner receives
    (public upstream download payload: recipient, course, fingerprint, QR)."""
    cid = certificateId.strip()
    if not cid:
        raise HTTPException(status_code=422, detail="certificateId is required")
    client = get_http(request)
    headers = pass_through_headers(request)
    try:
        resp = await client.request("GET", f"/v1/teachers/certificates/{cid}/download", headers=headers)
    except Exception as exc:
        raise _transport_error(exc)
    if resp.status_code >= 400:
        raise _relay_upstream_error(resp)
    try:
        return resp.json()
    except Exception:
        raise HTTPException(status_code=502, detail="upstream returned a malformed response")


@router.post("/{feature_key}/{action_key}")
async def act(request: Request, feature_key: str, action_key: str, payload: ActionIn):
    feature = _feature_or_404(feature_key)
    action = ACTIONS_BY_KEY.get((feature_key, action_key))
    if action is None:
        raise HTTPException(status_code=404, detail=f"unknown action '{action_key}' for feature '{feature_key}'")

    needs_target = "{id}" in action.path
    if needs_target and not payload.targetId:
        raise HTTPException(status_code=422, detail="targetId is required for this action")

    # Validate + coerce declared fields; undeclared submitted fields are dropped.
    # The top-level reason doubles as the value of a declared reason field.
    body: dict = dict(action.body_constants)
    for f in action.fields:
        raw = payload.fields.get(f.key)
        if (raw is None or raw == "") and f.key == action.reason_field and payload.reason.strip():
            raw = payload.reason.strip()
        if raw is None or raw == "":
            if f.required and f.key not in body:
                raise HTTPException(status_code=422, detail=f"missing required field: {f.key}")
            continue
        body[f.key] = _coerce(f.kind, raw)

    reason = payload.reason.strip()
    if action.reason_field and reason:
        body[action.reason_field] = reason

    # Resolve every {placeholder}: composite targetIds decompose via the
    # feature's id_template ("{courseId}/{id}" -> parts), explicit pathParams
    # win; anything left unresolved is a hard error (never hit upstream).
    path = action.path
    placeholders = set(re.findall(r"\{(\w+)\}", path))
    if placeholders:
        values: dict[str, str] = {}
        if feature.id_template and payload.targetId:
            keys = re.findall(r"\{(\w+)\}", feature.id_template)
            parts = payload.targetId.split("/")
            if len(parts) >= len(keys):
                values.update(dict(zip(keys, parts)))
        values.setdefault("id", payload.targetId or "")
        values.update({k: str(v) for k, v in (payload.pathParams or {}).items()})
        missing = [p for p in placeholders if not values.get(p)]
        if missing:
            raise HTTPException(status_code=422, detail=f"missing path parameters: {', '.join(sorted(missing))}")
        for p in placeholders:
            path = path.replace("{" + p + "}", values[p])
    client = get_http(request)
    headers = pass_through_headers(request)
    if action.audit_header and reason:
        headers["X-Audit-Reason"] = reason
    try:
        if action.method == "DELETE":
            resp = await client.request(action.method, path, headers=headers)
        else:
            resp = await client.request(action.method, path, headers=headers, json=body)
    except Exception as exc:
        raise _transport_error(exc)

    if resp.status_code >= 400:
        err_http = _relay_upstream_error(resp)
        # Failed/attempted actions are logged too (Module 07 immutability rules).
        audit.record(
            module=f"ops/{feature_key}",
            target=payload.targetId or "(new)",
            action=f"attempted {action.method} {path}",
            reason=str(err_http.detail)[:300],
            ip=request.client.host if request.client else None,
        )
        raise err_http

    audit.record(
        module=f"ops/{feature_key}",
        target=payload.targetId or "(new)",
        action=f"{action.method} {path}",
        reason=reason or str(body)[:200],
        ip=request.client.host if request.client else None,
    )
    try:
        return resp.json()
    except Exception:
        return {"ok": True}
