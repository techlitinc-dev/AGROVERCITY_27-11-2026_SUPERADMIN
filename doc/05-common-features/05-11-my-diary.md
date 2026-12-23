# Common Feature 05.11 — My Diary

> Source: `superadmin_modules.md` §4.5 row 11 · Module 5 of 7 · Pages: 1
> Shared anatomy & theme: [README](../README.md) §3–4 · Design rules: [README](../README.md) §2

## Purpose

**Read-only oversight** of **diary entries per user**. Sensitive personal content — superadmin sees it for support/abuse investigations only. Same view the per-persona dropdown opens, pre-filtered. **Hidden for Transporter** (see [04.08](../04-personas/04-08-transporter.md) exceptions).

**Route**: `/common/my-diary`

## KPI cards

Entries (30d) · active diarists · entries with photos · avg entries/user.

## Table columns

Date · user (name+persona) · title/excerpt · tags · type (income/expense/farmActivity/…) badge · amount (₹ for cash entries) · has photos badge · last edited.

## Filters

**Persona filter (mandatory, 9 in-scope minus hidden personas, multi)** · has-photos · table search.

## Detail drawer

Clicking a row opens the structured diary drawer: user card (name, persona, user ID), entry details (date, category, type, amount, crop, counterparty, trade type, quantity), full notes, photo gallery (thumbnails link to full image) and record-keeping timestamps (entry ID, created, last edited), plus a raw-JSON collapsible. **Read-only: no edit, no delete, no comment.**

## Per-user PDF report

A **User report** button opens the persona → user picker (same pattern as AI Analysis 05.04). The admin picks a user, sees a live summary (entries, last-30-days count, with-photos count, income/expense totals), enters a mandatory reason, and downloads `my_diary_report-<user>-<date>.pdf`:

1. **User** — name, phone, persona, user ID
2. **Summary** — total entries, entries (30d), entries with photos, income ₹, expense ₹, date range (first → last entry)
3. **Diary entries** — every entry (up to 300): date, title, category, type, amount (cash entries only), crop, counterparty, photo count

Entries are fetched across all pages of `/api/common/my-diary?user=<id>` (page size 100). The export is written to the audit log via `POST /api/dashboard/export` (widget `my_diary_user_report`).

## Admin actions & audit

None. This page is strictly read + export — exports require a mandatory reason via `AuditModal`/report modal and are written to the [Audit Log](../07-audit-log.md); any moderation need routes through user suspension in [03 Users & KYC](../03-users-and-kyc.md). Page views are audit-logged (sensitive-content access pattern).

## Export

CSV/JSON of the filtered table (audited, treated as sensitive export) · per-user PDF report (see above).

## Acceptance criteria

- [ ] Zero mutation controls rendered (verified in DOM snapshot test).
- [ ] Accessing this page writes an audit entry noting page view (sensitive-content access pattern).
- [ ] Hidden for Transporter — persona filter and per-persona dropdown never expose it for that persona.
- [ ] Row click opens the diary detail drawer with user, entry details, notes and photos.
- [ ] User report button exports the selected user's complete diary as a branded PDF and writes an audit entry with the mandatory reason.

## Traceability

Pages (1) — matches `superadmin_modules.md` §4.5 row 11 and §5 (Common feature views = 16).
