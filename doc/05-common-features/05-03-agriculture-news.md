# Common Feature 05.03 — Agriculture News

> Source: `superadmin_modules.md` §4.5 row 3 · Module 5 of 7 · Pages: 1
> Shared anatomy & theme: [README](../README.md) §3–4 · Design rules: [README](../README.md) §2

## Purpose

Cross-persona view of **published news items and their engagement**. Same view the per-persona dropdown opens, pre-filtered. Audio (TTS) items are out of scope for this console and are not listed.

**Route**: `/common/agriculture-news`

## KPI cards

Items published (30d) · total views · likes · shares.

## Table columns

Item · category · language · published date · author/source · views · likes · shares · status badge.

## Filters

**Persona filter (mandatory, 9 in-scope, multi — engagement segmented by persona)** · category · language · date range · search title.

> Implementation note: news items are platform content with no persona ownership upstream, so the persona filter is inert on this view until the upstream attaches authorship/engagement personas.

## Detail drawer

Full content preview (article body), engagement funnel, regional split.

## Admin actions

- **Add news** — "Add news" button opens a publish form (title*, vernacular title, summary, body, category, language, source, optional image URL, breaking flag) with a mandatory reason; publishes immediately to the News hub of every persona via `POST /api/common/agriculture-news` → upstream audited create (double-logged in the gateway audit trail).
- **Unpublish item** (misinformation/policy, `AuditModal` reason mandatory).
- Read-only otherwise.

## Export

CSV/JSON of the filtered table (audited).

## Acceptance criteria

- [x] Add news form publishes to every persona with a mandatory audit reason.
- [ ] Unpublish is audited with a mandatory reason and the item disappears from the user app immediately.
- [ ] Persona filter segments engagement, never hides other personas' rows silently.

## Traceability

Pages (1) — matches `superadmin_modules.md` §4.5 row 3 and §5 (Common feature views = 15).
