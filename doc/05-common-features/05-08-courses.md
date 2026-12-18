# Common Feature 05.08 — Courses

> Source: `superadmin_modules.md` §4.5 row 8 · Module 5 of 7 · Pages: 1
> Shared anatomy & theme: [README](../README.md) §3–4 · Design rules: [README](../README.md) §2

## Purpose

Cross-persona view of **all courses, enrollments, and completion** (Gurukul ecosystem-wide). Same view the per-persona dropdown opens, pre-filtered.

**Route**: `/common/courses`

## KPI cards

Courses live · **pending approval** · enrollments (30d) · completions (30d) · completion rate · revenue (30d, if paid).

## Table columns

Two tabs:
- **Courses**: course · instructor (name) · category · lessons · enrolled · completion % · rating · status badge.
- **Enrollments**: enrollment id · date · learner (name+persona) · course · progress % · completed date · certificate issued badge.

## Filters

**Persona filter (mandatory, 9 in-scope, multi — learner persona)** · category · status · date range · search course/learner.

## Detail drawer

Course: curriculum outline, pricing, enrollment trend. Learner: progress timeline, quiz scores, certificate link.

## Admin actions

- **Approve course** and **reject course** directly from the Courses tab (ops engine `gurukul_courses`; reject requires a mandatory reason, both are audit-logged). Approve publishes the course — rejected keeps it hidden.
- **Suspend / delete** a course (policy violation, `AuditModal` reason mandatory).
- The Gurukul persona Course Builder view (04.06) exposes the same moderation actions.
- Approval gate (enforced app-backend side): instructor-created courses always start `pendingReview` (`autoPublish` no longer bypasses review, and the instructor edit path cannot set `published` directly). The user-facing course catalogue lists `published` courses only, so **a course becomes visible to all users only after admin approval**.

## Export

CSV/JSON per active tab (audited).

## Acceptance criteria

- [x] Pending-approval KPI counts courses awaiting review; approve/reject available on the Courses tab (audited, reason on reject).
- [x] Instructor courses cannot go live without admin approval (no autoPublish/instructor-publish bypass).
- [ ] Completion rate KPI = completed/enrolled over the filtered set, recomputed on filter change.
- [ ] Suspend is audited with a mandatory reason.
- [ ] Certificate links open the verification view (read-only).

## Traceability

Pages (1) — matches `superadmin_modules.md` §4.5 row 8 and §5 (Common feature views = 16).
