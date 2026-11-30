"""Operations engine — one generic, audited gateway for persona/platform ops.

Every feature here maps 1:1 onto verified upstream admin endpoints (swagger):
list (GET) plus row actions (approve/reject/edit/update/delete/create) with
request bodies taken from the upstream OpenAPI schemas. Features appear in the
SPA only through GET /api/operations/catalog, so nothing renders without a
real endpoint behind it. Every mutating call is written to the audit log.
"""

from dataclasses import dataclass, field

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from app import audit
from app.upstream import get_http, pass_through_headers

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
    filters: tuple[tuple[str, str, tuple[tuple[str, str], ...]], ...] = ()  # (param, label, options)
    search: bool = False
    actions: tuple[Action, ...] = ()


F = ActionField

FEATURES: tuple[Feature, ...] = (
    # ---------------------------------------------------------------- global
    Feature(
        key="approvals",
        persona="platform",
        title="Approvals",
        description="Pending approval requests across all personas and content types.",
        list_path="/v1/admin/approvals",
        id_keys=("approvalId", "id"),
        columns=(
            ("approvalId", "ID", TEXT),
            ("type", "Type", BADGE),
            ("title", "Title", TEXT),
            ("submittedBy", "Submitted by", TEXT),
            ("submittedAt", "Submitted", DATE),
            ("status", "Status", BADGE),
        ),
        filters=(("status", "Status", (("pending", "Pending"), ("approved", "Approved"), ("rejected", "Rejected"))),),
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
            Action("delete", "Delete", "DELETE", "/v1/admin/content/news/{id}", confirm=True, tone="danger"),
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
            Action("delete", "Remove", "DELETE", "/v1/admin/vyapari/connections/{id}", confirm=True, tone="danger", audit_header=True),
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
                   body_constants={"action": "approve"}),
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
        "fields": [f.__dict__ for f in a.fields],
        "confirm": a.confirm,
        "tone": a.tone,
        "creates": "{id}" not in a.path,
        "auditHeader": a.audit_header,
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
        "filters": [{"param": p, "label": l, "options": [{"value": v, "label": o} for v, o in opts]} for p, l, opts in f.filters],
        "search": f.search,
        "actions": [_serialize_action(a) for a in f.actions],
    }


class ActionIn(BaseModel):
    targetId: str | None = None
    fields: dict[str, object] = {}
    reason: str = ""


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
    params: dict = {"page": page, "pageSize": pageSize}
    if status:
        params["status"] = status
    try:
        resp = await client.request("GET", feature.list_path, headers=headers, params=params)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"upstream error: {exc}")
    if resp.status_code in (401, 403):
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    if resp.status_code >= 400:
        raise HTTPException(status_code=502, detail=f"upstream {feature.list_path} returned {resp.status_code}")
    payload = resp.json()
    if isinstance(payload, dict) and isinstance(payload.get("error"), dict):
        code = payload["error"].get("code", "UPSTREAM_ERROR")
        status_code = 401 if code in ("UNAUTHORIZED", "TOKEN_EXPIRED") else 502
        raise HTTPException(status_code=status_code, detail=payload["error"].get("message", code))
    data, total = _extract_rows(payload)
    return {"rows": data, "total": total, "page": page, "pageSize": pageSize}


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

    path = action.path.replace("{id}", payload.targetId or "")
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
        raise HTTPException(status_code=502, detail=f"upstream error: {exc}")

    if resp.status_code in (401, 403):
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    if resp.status_code >= 400:
        detail = f"upstream returned {resp.status_code}"
        try:
            err = resp.json().get("error", {})
            detail = err.get("message") or detail
        except Exception:
            pass
        raise HTTPException(status_code=502, detail=detail)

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
