# Module 01 — Admin Auth & Profile

> Source: `superadmin_modules.md` §4.1 · Module 1 of 7 · Pages: 2
> Shared anatomy & theme: [README](README.md) §3–4 · Design rules: [README](README.md) §2

## Purpose

Gatekeeper module. Authenticates the superadmin operator and manages their own account. Every other module sits behind its session. Auth is the **only** module where the actor is the admin themselves, not user data — so no KPI/table anatomy here; screens are form-based but keep the app theme.

## Routes

| Route | Page |
|---|---|
| `/login` | Admin Login |
| `/profile` | Admin Profile |

## Page 1 — Admin Login

**Route**: `/login` (public; redirects to `/` when already authenticated)

**Layout**: farmer-app theme — radial dark gradient with animated particle-network canvas and ambient glow blobs; glassmorphic split card (brand panel left with logo + AGROVERCITY / Superadmin Console, auth panel right headed **"Sign In"**), `slide-up` entrance. No role badges, status pills or provisioning footnotes on the card.

**Fields & behaviour**
- Operator Email + Password (show/hide toggle) — single credential pair per operator.
- Submit → `POST /api/auth/login-email` → gateway verifies email/password locally, then exchanges the seeded service account for an upstream session (phone+MPIN stays upstream-only); JWT session via `AuthContext`.
- Security: in-memory throttle per email — `LOGIN_MAX_ATTEMPTS` (default 5) failures → `LOGIN_LOCKOUT_SECONDS` lockout with live countdown on the card; error message stays generic ("Invalid email or password").
- Failed logins and lockouts are written to the Audit Log (module 07) automatically — reason string: `invalid credentials` / `account locked …s`.

## Acceptance criteria

**Login**
- [ ] Valid credentials land on Dashboard within 2 clicks total (login → dashboard).
- [ ] 5 wrong passwords lock the account (default lockout window) with a clear countdown message.
- [ ] Session survives refresh (token in httpOnly cookie or secure storage); `/login` redirects to `/` when active.
- [ ] Every login success/failure appears in the Audit Log with operator email + IP.

## Page 2 — Admin Profile

**Route**: `/profile`

**Sections**
1. **Profile card** — name, mobile, role (`Superadmin`), avatar initial, created date. Read-only except display name.
2. **Change password** — current password → new password (×2). Rules: min 8 characters, must differ from the current one; requires the current password to succeed and failed attempts count toward the login lockout. Optional reason recorded in the audit log.
3. **Recovery email** — secondary email for account recovery. Set or updated from a modal after confirming the current password; the saved address is shown on the profile.
4. **Active sessions list** — table: device/browser, IP, last active, created; action **Revoke** (per-row, `AuditModal` reason required; current session cannot revoke itself).
5. **Logout** — clears session, returns to `/login`. Audited with reason `logout`.

**Profile**
- [ ] Password change rejects mismatched/short passwords with inline errors and never reveals the current password.
- [ ] Recovery email updates only after the current password is confirmed.
- [ ] Revoked sessions are invalidated server-side and disappear from the list immediately.
- [ ] Login, logout, and session revoke events are visible in the Audit Log.

## Operator notes

Operators log in with the mobile + MPIN issued by platform ops (seeded via `backend/app/data/superadmin_seed.py` in the source repo). There is no self-signup.

## Traceability

Pages (2): Admin Login, Admin Profile — matches `superadmin_modules.md` §4.1 and §5 (Auth & Profile = 2).
