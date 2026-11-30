#!/usr/bin/env bash
# Rebuild + run the Agrovercity Superadmin web app in one shot.
# Usage:  bash scripts/rebuild-run.sh        (from anywhere)
# Does: stop services → full build (tsc + vite) → start everything → health check.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "==> 1/5 Stopping services"
bash scripts/stop.sh || true

echo "==> 2/5 Ensuring the upstream API (:8000) is up"
bash /root/Agrovercity_project/AGROVERCITY_05_10_2026/scripts/ensure-up.sh || true

echo "==> 3/5 Full production build (tsc + vite)"
( cd superadmin && npm run build )

echo "==> 4/5 Starting services"
bash scripts/start.sh

echo "==> 5/5 Waiting for the app to answer on :5272"
OK=0
for _ in $(seq 1 45); do
  if curl -sf -o /dev/null http://127.0.0.1:5272/; then OK=1; break; fi
  sleep 1
done

if [ "$OK" = "1" ]; then
  CODE=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5272/)
  echo
  echo "✅ Superadmin web app is UP — http://65.20.92.22:5272/ (HTTP $CODE)"
else
  echo "❌ App did not respond on :5272 — check logs/public5272.log" >&2
  exit 1
fi
