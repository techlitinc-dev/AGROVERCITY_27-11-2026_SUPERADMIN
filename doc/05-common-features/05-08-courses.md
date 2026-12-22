# Common Feature 05.08 — Courses

> Source: `superadmin_modules.md` §4.5 row 8 · Module 5 of 7 · Pages: 1
> Shared anatomy & theme: [README](../README.md) §3–4 · Design rules: [README](../README.md) §2

## Purpose

Cross-persona view of **all courses, enrollments, and completion** (Gurukul ecosystem-wide). Same view the per-persona dropdown opens, pre-filtered.

**Route**: `/common/courses`

## KPI cards

Courses live · **pending approval** · **certificates to verify** · enrollments (30d) · completions (30d) · completion rate · revenue (30d, if paid).

## Table columns

Three tabs:
- **Courses**: course · instructor (name) · category · lessons · enrolled · completion % · rating · status badge.
- **Enrollments**: date · learner (name · phone · persona) · course (title, resolved from the course id) · progress bar % · status badge (completed / in progress / not started — completed is derived from `isCompleted`, stale doc fields are overridden) · certificate id.
- **Certificates**: certificate id · recipient name · course · instructor · status (`awaiting instructor`, `pending admin`, `approved`, `rejected`) · requested date · issued date.

## Filters

**Persona filter (mandatory, 9 in-scope, multi — learner persona)** · **course picker** (dynamic options from the live course list — narrows all three tabs to that course) · category · status · date range · search course/learner.

## Detail drawer

Course: curriculum outline, pricing, enrollment trend. Learner: progress timeline, quiz scores, certificate link.

**Per-course drill-down (enrolled users + certificates).** Clicking a course on the Courses tab (or on the `gurukul_courses` operations page) opens a dedicated drawer fed by `GET /api/operations/gurukul/course-detail?courseId=…`. It merges the upstream enrollments and certificate views for that one course: a summary strip (enrolled / completed / in progress / not started / awaiting instructor / pending verification / verified & issued / rejected) and a per-user table — learner (name, phone, account), location, enrolled date, progress bar, completion status, certificate status with rejection reason, certificate ID, requested/issued dates. Read-only: verification actions stay on the Certificates tab (`gurukul_certificates`). Unknown course → 404, missing `courseId` → 422.

## Admin actions

- **Approve course** and **reject course** directly from the Courses tab (ops engine `gurukul_courses`; reject requires a mandatory reason, both are audit-logged). Approve publishes the course — rejected keeps it hidden.
- **Suspend / delete** a course (policy violation, `AuditModal` reason mandatory).
- The Gurukul persona Course Builder view (04.06) exposes the same moderation actions.
- Approval gate (enforced app-backend side): instructor-created courses always start `pendingReview` (`autoPublish` no longer bypasses review, and the instructor edit path cannot set `published` directly). The user-facing course catalogue lists `published` courses only, so **a course becomes visible to all users only after admin approval**.
- **Certificate verification gate** (ops engine `gurukul_certificates`, upstream `/v1/admin/gurukul/certificates*`): completing lessons no longer auto-issues a certificate. The instructor generates a completion certificate for a learner (`pending_admin`), which raises a `Needs action` notification in the header bell. On the Certificates tab the admin can **Generate certificate** (admin-side path of stage 4 — creates the certificate for a completed learner who is stuck at *awaiting instructor*, e.g. when the instructor hasn't acted; audited, refuses before completion, 409 if already pending, notifies learner and instructor), **Edit user info** (name/phone/village/district/state/note stored on that certificate only, without altering the user's main profile), **Verify & issue** (unlocks learner view/download and public QR verification, and notifies the learner), or **Reject** with a mandatory reason (learner and instructor notified; instructor can correct and resubmit). Legacy certificates issued before this gate remain valid.
- **Certificate preview (stage 6, admin side)**: clicking a certificate row opens a drawer whose last section shows the certificate exactly as issued to the learner — recipient, course, institution, issued date, verification URL and the tamper-evident SHA-256 fingerprint (`GET /api/operations/gurukul/certificate-view?certificateId=…`, proxied from the public upstream download payload; 403 relay until verified).

## Export

CSV/JSON per active tab (audited).

## Acceptance criteria

- [x] Pending-approval KPI counts courses awaiting review; approve/reject available on the Courses tab (audited, reason on reject).
- [x] Instructor courses cannot go live without admin approval (no autoPublish/instructor-publish bypass).
- [x] Certificates to verify KPI counts `pending_admin` certificates; Edit user info / Verify & issue / Reject available on the Certificates tab (audited).
- [x] Clicking a course shows its enrolled users in detail with per-user certificate state (course-detail drawer).
- [x] Admin can generate a certificate for a completed learner from the Certificates tab (audited; blocked before completion and when already pending) and preview the issued certificate payload (recipient, fingerprint, verification URL).
- [x] Learners can view, download, and publicly QR-verify a certificate only after admin verification.
- [ ] Completion rate KPI = completed/enrolled over the filtered set, recomputed on filter change.
- [ ] Suspend is audited with a mandatory reason.

## Traceability

Pages (1) — matches `superadmin_modules.md` §4.5 row 8 and §5 (Common feature views = 16).
