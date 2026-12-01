#!/usr/bin/env bash
# Start backend (8000) and frontend (5173) together; Ctrl+C stops both.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/backend" && ../.venv/bin/python -m uvicorn app.main:app --port 8000 --log-level warning &
BACK=$!
cd "$ROOT/frontend" && npx vite --port 5173 --strictPort --logLevel warn &
FRONT=$!
trap 'kill $BACK $FRONT 2>/dev/null' EXIT INT TERM
sleep 3
cat <<TXT

  GPCOps is running
  App:      http://localhost:5173
  API docs: http://localhost:8000/docs

  Staff accounts (email and password): data/accounts.csv
  Example: ahmad.bensalah.pm@gpc.com is a project manager.

TXT
wait
