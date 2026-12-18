# Common Feature 05.04 — AI Analysis

> Source: `superadmin_modules.md` §4.5 row 4 · Module 5 of 7 · Pages: 1
> Shared anatomy & theme: [README](../README.md) §3–4 · Design rules: [README](../README.md) §2

## Purpose

Cross-persona view of **AI analysis runs: inputs and results**. Oversight of what users ask the AI and what it answers. Same view the per-persona dropdown opens, pre-filtered.

**Route**: `/common/ai-analysis`

## KPI cards

Runs (30d) · unique users · avg response time · failure rate · top analysis type.

## Table columns

Run id · timestamp · user (name+persona) · analysis type · input summary · language · response time · status badge · feedback thumb (↑/↓ if given).

## Filters

**Persona filter (mandatory, 9 in-scope, multi)** · analysis type · language · status · feedback · date range · search input text.

> Implementation note: the upstream run log is anonymized (no user id), so the persona filter is inert on this view by design.

## Detail drawer

Full input (prompt/form data), full AI output, model/version tag, latency, user feedback.

## Admin actions & audit

None (pure oversight) — no mutating AI runs. Exports require a mandatory reason via `AuditModal` and are written to the [Audit Log](../07-audit-log.md).

## Export

- **CSV** of the filtered table (audited) — via the header ⋮ menu.
- **PDF report** (audited) — same ⋮ menu → "Export PDF". Client-side generated (jsPDF + jspdf-autotable) with: header (title, generated at/by, applied filters), summary KPI table, breakdown-by-analysis-type table (runs, runs 30d, failures, avg response, avg confidence), and the run-log detail table (capped at 300 rows).
- **User report PDF** (audited) — "User report" button: pick a persona → pick a user (loaded from the persona's user list) → optional feature filter → preview summary → mandatory reason → PDF. Backed by `GET /api/common/ai-analysis/users/{userId}/decisions` (gateway → farmer-360 AI analytics over the user's `users/{id}/ai_decisions` log, enriched with the user brief, with per-feature summary stats). The PDF contains: user table (name, phone, persona(s), id), summary KPI table, breakdown-by-feature table, and the decision log (capped at 200 rows).

## Acceptance criteria

- [x] PDF report of the platform run log with summary + per-type breakdown + detail tables.
- [x] Per-user AI report export by persona → user, audited with mandatory reason.
- [ ] Input/output pair is always shown together in the drawer (full auditability of AI advice).
- [ ] Model/version tag visible on every run for reproducibility.
- [ ] No mutation buttons exist on this page.

## Traceability

Pages (1) — matches `superadmin_modules.md` §4.5 row 4 and §5 (Common feature views = 16).
