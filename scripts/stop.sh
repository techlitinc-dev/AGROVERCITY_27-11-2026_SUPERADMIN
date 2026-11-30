#!/usr/bin/env bash
# Stop the superadmin backend gateway and frontend dev server.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOGS="$ROOT/logs"

# Old names are included so a stop cleans up services started before the consolidation.
for name in frontend backend public80 public8080 public5274 public5275 public5272 redirects builder; do
  pidfile="$LOGS/$name.pid"
  if [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
    kill "$(cat "$pidfile")" 2>/dev/null && echo "$name stopped (pid $(cat "$pidfile"))"
  else
    echo "$name not running (pidfile)"
  fi
  rm -f "$pidfile"
done

# Safety net: kill any orphaned builder from an earlier start whose pidfile was
# overwritten — only the pidfile-named one is caught above, duplicates are not.
pkill -f "AGROVERCITY_27-11-2026_SUPERADMIN/superadmin/node_modules/.bin/vite build --watch" \
  2>/dev/null && echo "killed orphaned builder process(es)" || true

# Safety net: free the fixed ports in case a wrapper/pid drift left a child behind.
for port in 5272 8010; do
  if command -v fuser >/dev/null 2>&1; then
    fuser -k "${port}/tcp" 2>/dev/null && echo "killed leftover process on :$port" || true
  fi
done
