# Module 03 — Users & KYC

> Source: `superadmin_modules.md` §4.3 · Module 3 of 7 · Pages: 3
> Shared anatomy & theme: [README](README.md) §3–4 · Design rules: [README](README.md) §2

## Purpose

The operator's people workspace: find any user, see their complete cross-persona footprint, create accounts, correct records, and clear the KYC queue. The state-changing actions in this module are **create user**, **edit profile**, **KYC override** (verified / rejected / pending / resubmission requested), **suspend / reactivate**, **MPIN reset**, and **KYC approve / reject** — all audited with a mandatory reason.

## Page 1 — Users Directory

**Route**: `/users`

**KPI cards**: total users · KYC-verified % · suspended count · new today.

**Table columns**: Name · Mobile · Persona(s) (chips, alphabetical) · KYC status badge · Joined date · Suspended badge (if any). Sort on every column; default sort = joined date desc.

**Filters**: search (name/mobile) · persona (9 in-scope, multi) · KYC status · suspended · joined date range.

**Detail drawer**: row click → open [User 360°](#page-2--user-360-detail) for that user.

**Admin actions**:
- **Add User** → form (name, phone, email, persona, state, district, initial account + KYC status) inside the reason-mandatory `AuditModal` flow. The upstream ignores any MPIN at creation, so credentials are bootstrapped with an **initial 6-digit OTP** issued via the admin reset flow — shown once to the operator; the user sets their own MPIN through the standard reset flow. Duplicate-phone conflicts surface the upstream error and are not audited.

**Export**: CSV/JSON of the filtered set (audited).

## Page 2 — User 360° Detail

**Route**: `/users/:userId`

Full footprint for one user, as stacked read-only sections (each lazy-loads):

1. **Profile** — name, mobile, personas, joined, language, referral code.
2. **KYC documents** — doc type, number (masked), images, status; link to queue entry.
3. **Activity by feature** — for every feature the user has touched (A–Z): record count + last active; row click jumps to that feature's data view pre-filtered to this user.
4. **Coins** — balance, lifetime earned/spent, last 20 ledger entries (link [05-07](05-common-features/05-07-coins-and-rewards.md)).
5. **Referrals** — invited users, rewards paid (link [05-10](05-common-features/05-10-invite-and-earn.md)).
6. **Ratings & reviews** — given and received (link [05-14](05-common-features/05-14-ratings-and-reviews.md)).
7. **User Activity** — a button in the profile action row (first position, alongside Edit Profile / Override KYC / Suspend) opening a tabbed modal (20/page lists):
   - **Login activity** (default tab) — every login of this user: timestamp, device, **IP address**, geolocation, auth method, success/failure badge (upstream `/v1/admin/users/{id}/logins`).
   - **Activity log** — the itemized per-user event stream: event type, category, resource, IP, timestamp (upstream `/v1/admin/users/{id}/activities`).
   - **Active sessions** — live sessions with device, IP, last-active and a "current" marker; revoke one or all from here (upstream `/v1/admin/users/{id}/sessions`).
   - **Admin actions** — the upstream audit trail of operator actions against this account (upstream `/v1/admin/users/{id}/audit-trail`).

   > Implementation note: all four tabs show **real data only**. Login activity is recorded upstream on every full-session login (MPIN / OTP / Firebase / biometric / quick) with device, real client IP (X-Forwarded-For aware), auth method and timestamp; explicit sign-outs are recorded too, so each row shows **logged-in → logged-out time with session duration** (or an `Active` badge while still logged in). Active sessions still await a queryable session registry.

**Admin actions** (each opens `AuditModal`, reason mandatory):
- **Edit Profile** → prefilled form of the upstream-editable fields (name, phone, email, state, district, address, language, bank account no., IFSC, bank name); only filled fields are sent, empty fields stay unchanged. **State** is a dropdown of all Indian states/UTs and **District** a dependent dropdown of that state's districts (same `STATE_DISTRICTS` dataset as the web app); a saved value outside the list is kept as an extra option, and switching state clears a district that does not belong to the new state. Audit entry: `profile_updated`.
- **Override KYC** → set the user's KYC to **verified / rejected / pending / resubmission requested**, optionally scoped to one document, with remarks the user sees. Adds the resubmission state the queue's approve/reject lacks; audit entry: `kyc_override`. The upstream user-notification for resubmissions has no timeout, so the gateway caps the wait, verifies the status change landed, and reports a warning if the notification could not be confirmed.
- **Suspend** / **Reactivate** — toggles access; suspended users see a block screen in the app.
- **MPIN reset** — issues a temporary MPIN (shown once to operator, forced change on next login).
- **Revoke sessions** — force-logout all of the user's sessions or one specific session (from the User Activity modal's Active sessions tab); audit entry: `sessions_revoked`.

**Export**: full 360° report as CSV/JSON bundle (audited).

## Page 3 — KYC Queue

**Route**: `/kyc`

**KPI cards**: pending · approved today · rejected today · avg turnaround (days).

**Table columns**: Submitted · User (name+mobile) · Persona · Doc type · Status badge · Reviewer · Remark. Default sort = submitted asc (oldest first — fairness).

**Filters**: status · persona · doc type · date range.

**Detail drawer**: document images side-by-side with the captured fields; zoom on images.

**Admin actions**:
- **Approve** → status verified; audited, reason auto-note `kyc_approved` + optional comment.
- **Reject** → **remark is mandatory** (field inside `AuditModal`, blocked until filled); user is notified with the remark.

**Export**: queue snapshot CSV/JSON (audited).

## Cross-module rules

- Create user, edit profile, KYC override, suspend/reactivate, MPIN reset, and every KYC decision must appear in the [Audit Log](07-audit-log.md) before the UI marks the action complete (optimistic UI allowed only with rollback on failure).
- The directory's persona filter offers only the 9 in-scope personas.

## Acceptance criteria

- [ ] Directory search finds a user by partial mobile within 300 ms on seed data.
- [ ] 360° shows every feature the user has used, A–Z, with correct counts; deep-links carry the user filter.
- [ ] 360° shows the itemized per-user activity log and the login history with device + IP per login; revoking sessions forces logout and lands in the Audit Log as `sessions_revoked`.
- [ ] Reject without a remark cannot be submitted; approve/reject reflect in the directory's KYC status immediately.
- [ ] Add User creates the account (persona mapped to the upstream role), shows the initial OTP exactly once, and lists the new user in the directory; duplicate phones surface the upstream error without an audit entry.
- [ ] Edit Profile changes only the fields the operator filled and rejects a no-change submit.
- [ ] Override KYC supports verified / rejected / pending / resubmission requested, reflects in the directory immediately, and warns (without failing) when the upstream notification cannot be confirmed.
- [ ] Suspended user cannot log in to the app (verified against backend), and all eight action types — `user_created`, `profile_updated`, `kyc_override`, `suspend`, `reactivate`, `mpin_reset`, `kyc_approved`, `kyc_rejected` — appear in the Audit Log.

## Operator notes

Work the KYC queue oldest-first. Use User 360° before any suspension — the page exists so decisions are made on full context, not a single row. Prefer **resubmission requested** over a plain reject when the fix is easy for the user (blurry photo, mismatched name) — it keeps them in the funnel and tells them exactly what to fix.

## Traceability

Pages (3): Users Directory, User 360° Detail, KYC Queue — matches `superadmin_modules.md` §4.3 and §5 (Users & KYC = 3).
