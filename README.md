# Agrovercity Superadmin (27-11-2026)

Superadmin operations console for the Agrovercity ecosystem — a read-first, data-analyst web app.
Spec: [`superadmin_modules.md`](superadmin_modules.md) · Build instructions per module: [`doc/`](doc/README.md).

## Status

- **Module 01 — Admin Auth & Profile**: implemented (backend gateway + React SPA).
- **Module 02 — Dashboard (Global KPIs)**: implemented.
- **Module 03 — Users & KYC**: implemented — directory, User 360° (incl. per-user activity log, login history with device/IP, active sessions with audited revoke), KYC queue.
- **Module 04 — Personas**: module pages implemented for the 9 in-scope personas.
- **Module 05 — Common Features**: all 16 cross-persona views implemented, with the multi-select persona filter (9 in-scope, A–Z) applied across rows and KPIs.
- **Module 06 — Reports & Exports** and **Module 07 — Audit Log**: implemented.

## Repo layout

```
doc/          Module instruction files (the spec for every screen)
backend/      FastAPI gateway — proxies Module 01 auth calls to the deployed AGROVERCITY API
superadmin/   React SPA (Vite + TypeScript + Tailwind, agri/harvest/earth theme)
```

The gateway is intentionally thin: it holds no credentials of its own, forwards
`Authorization` / `X-API-Key` / `X-Audit-Reason` headers, orchestrates the
change-MPIN flow (verify old → set new), and serves the built SPA in production.
Upstream base URL is env-configurable (`UPSTREAM_BASE_URL`, default
`http://65.20.92.22:8000` — see the Swagger at `/docs` on that host).

## Quickstart

```bash
# 1. Backend gateway (port 8010 — 8000 is commonly taken by other local services)
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --port 8010
# Gateway Swagger UI: http://localhost:8010/docs (in production the same app
# serves it on the public port: http://<host>:5272/docs)

# 2. Frontend dev server (superadmin app on :5273, proxies /api → http://localhost:8010)
#    (5173 is reserved for the main Agrovercity web app)
cd superadmin
npm install
npm run dev        # http://localhost:5273

# Tests (mocked upstream, no network needed)
cd backend && .venv/bin/python -m pytest tests
```

Production mode: `cd superadmin && npm run build`, then the gateway serves the SPA
from `superadmin/dist` on the same origin (no CORS issues).

**Deploys & caching**: the app shell is served `no-store`; bundles are content-hashed.
Rebuilds keep previous bundles (Vite `emptyOutDir: false`) so browser tabs holding the
older shell keep working after a deploy — tabs auto-reload onto the new bundle within
~45s, and a self-healing watchdog in `index.html` force-reloads once if a bundle ever
404s (no more "clear site data" after updates). Missing hashed assets fail fast (404 in
≤2s) instead of hanging. `scripts/start.sh` prunes bundles older than 7 days.

## Operator login (dev)

The superadmin web app signs in with **email + password**, verified by the gateway
(`POST /api/auth/login-email`) with a local failed-attempt throttle (5 failures →
15-minute lockout). On success the gateway exchanges the seeded upstream service
account (`UPSTREAM_SERVICE_PHONE` / `UPSTREAM_SERVICE_MPIN`, default
`+919000000001` / `1234`) for an API session — the rest of the app (profile,
sessions, change-MPIN) works on that upstream session.

| Env var | Default |
|---|---|
| `ADMIN_EMAIL` | `admin@gmail.com` |
| `ADMIN_PASSWORD` | `admin` |

> Owner decision: this replaces the mobile + MPIN login specified in `doc/01`.
> Override the defaults via environment variables before exposing this anywhere real.

> **Seeding is a prerequisite.** If login fails with an upstream error, the service
> account must exist: run
> [`backend/scripts/seed_superadmin_users.py`](https://github.com/techlitinc-dev/AGROVERCITY-05_10_2026/blob/main/backend/scripts/seed_superadmin_users.py)
> from the `AGROVERCITY-05_10_2026` repo on the API server
> (`PYTHONPATH=. ./.venv/bin/python scripts/seed_superadmin_users.py`).

## What talks to what

```
Browser ──/api/*──► gateway (:8010) ──/v1/*──► deployed API (65.20.92.22:8000)
   ^ same origin in prod (SPA served by gateway); in dev, Vite proxies /api
```
