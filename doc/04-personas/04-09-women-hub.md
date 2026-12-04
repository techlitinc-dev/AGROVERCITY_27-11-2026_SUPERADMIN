# Module 04.09 — Persona: Women Hub

> Source: `superadmin_modules.md` §4.4.9 · Module 4 of 7 · Pages: 1 overview + 3 feature views + 2 read-only directories (G18) = 6
> Shared anatomy & theme: [README](../README.md) §3–4 · Design rules: [README](../README.md) §2

## Purpose

Data-analyst module for the Women Hub persona: 1 overview page + 3 persona-specific feature views (read + export only).

## Persona Overview

**Route**: `/personas/women-hub`

KPIs: total women-hub users · active enterprises · income recorded (30d) · kitchen gardens active · business ledger entries (30d). Recent records strip + trend.

**Persona dropdown menu** (two partitions):
- **PERSONA-SPECIFIC FEATURES**: Home Enterprise Income · Kitchen Garden Planner · My Business & Management · Businesses Directory · Enquiries Directory
- **COMMON FEATURES**: 16 hubs pre-filtered to Women Hub.

## Feature views

### Home Enterprise Income
- Route: `/personas/women-hub/home-enterprise-income`
- KPIs: income entries (30d) · total income (30d) · avg per user · top enterprise category.
- Table: date · user (name+mobile) · enterprise · category · amount · note. Filters: category, date range, amount range.

### Kitchen Garden Planner
- Route: `/personas/women-hub/kitchen-garden-planner`
- KPIs: gardens planned · active · harvests logged · top grown item.
- Table: user · garden size · items planted · planted date · stage · harvests logged. Filters: stage, item, date.

### My Business & Management
- Route: `/personas/women-hub/business-management`
- KPIs: ledgers active · customer profit/loss entries (30d) · remaining payments outstanding · cash payments (30d).
- Tables (tabs):
  - **Customer P&L**: customer · income · expense · profit/loss · period. Filters: period, profit sign.
  - **Remaining-payment ledger**: customer · amount due · since · last reminder. Filters: ageing bucket.
  - **Cash-payment ledger**: date · customer · amount · received by. Filters: date, customer.
- Note: ledgers include customer profit/loss, remaining-payment and cash-payment ledgers per `superadmin_modules.md` §4.4.9.

### Businesses Directory (G18)
- Route: `/personas/women-hub/businesses`
- Read-only directory of every women-hub business: name · owner · category · location summary · status (active/paused) · product count · enquiry count · created date · business ID.
- KPIs: businesses · active · paused · enquiries received. Search across name/owner/category/area; status filter; paginated (50/page); row opens a detail modal (full administrative summary + recent enquiries) with a "view all enquiries" deep link.
- Backed by `GET /v1/admin/women-hub/businesses` + `GET /v1/admin/women-hub/businesses/{id}` (explicit field allowlist — no coordinates, photos or credential fields).

### Enquiries Directory (G18)
- Route: `/personas/women-hub/enquiries` (deep-linkable `?businessId=` filter)
- Read-only directory of every requirement/enquiry: business (joined) · enquirer · product · message · status (pending/responded) · response · received/responded timestamps.
- KPIs: enquiries · pending · responded · responded (30d). Search across enquirer/business/product/message; status filter; paginated.
- Backed by `GET /v1/admin/women-hub/enquiries`.

## Admin actions & audit

Income, garden and ledger records are manageable through the audited operations engine (`women_hub_income`, `women_hub_gardens`, `women_hub_ledgers`). Every mutation and export requires a reason and is written to the [Audit Log](../07-audit-log.md).

## Acceptance criteria

- [ ] Dropdown partitions exactly as above; persona-specific items A–Z.
- [ ] All 3 views use the shared template, pre-filtered to Women Hub; Business & Management has all three ledger tabs.
- [ ] Mutations only via the audited operations engine (income, gardens, ledgers).
- [ ] Each view exports CSV/JSON (audited).

## Traceability

Pages (4): 1 overview + 3 persona-specific views — matches `superadmin_modules.md` §4.4.9 and §5 (Women Hub = 3 features).
