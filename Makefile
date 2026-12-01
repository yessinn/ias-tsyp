# One command: make demo  (reset DB, seed, start backend + frontend, print URLs and demo users)
PY := .venv/bin/python
.PHONY: demo setup reset backend frontend test e2e simulate build

setup:
	@test -d .venv || python3 -m venv .venv
	@.venv/bin/pip install -q -r backend/requirements.txt
	@cd frontend && npm install --silent
	@$(PY) scripts/make_env.py

reset:
	@$(PY) scripts/reset_db.py

demo: setup reset
	@bash scripts/demo.sh

backend:
	@cd backend && ../$(PY) -m uvicorn app.main:app --port 8000 --reload

frontend:
	@cd frontend && npm run dev

test:
	@cd backend && ../$(PY) -m pytest -q

e2e:
	@node scripts/e2e.cjs && node scripts/e2e_requests.cjs && node scripts/e2e_users.cjs && node scripts/e2e_lang.cjs && node scripts/e2e_notify.cjs

simulate:
	@$(PY) simulation/run.py

build:
	@cd frontend && npm run build
