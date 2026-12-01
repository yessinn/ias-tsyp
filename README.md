# GPCOps

Project-card ERP for Green Power Company, a solar installer in Sfax (IEEE IAS TSYP14).
Clients request an installation, the site is studied, the kit is sized automatically, then one
project card goes through warehouses, dispatch and installation to after-sales.

Sample data only: people, prices, stock and dates are invented.

## Run it

You need Python 3.11+, Node 18+ and `make`.

```bash
make demo
```

This creates `.venv`, installs the packages, writes `.env` with a random secret, resets the
database, imports `data/seed/*.csv`, adds the simulated history, and starts:

- app: <http://localhost:5173>
- API docs: <http://localhost:8000/docs>

Sign in with a work email and password. The email shows the role:
`first.last.<role>@gpc.com`, for example `ahmad.bensalah.pm@gpc.com` is a project manager.

| Ending | Role |
|---|---|
| `.pm` | Project manager |
| `.wh1` / `.wh2` | Warehouse 1 (heavy) / Warehouse 2 (small) |
| `.purchasing` | Purchasing |
| `.tech` | Technical engineer (site visits) |
| `.techmgr` | Technical manager (kit approval) |
| `.finance` | Finance (validates payments) |
| `.hr` | Human resources (punctuality, bonus rules) |
| `.admin` | Administrator (users, settings) |
| `.crew` | Field crew (phone) |

Every email and its password are in `data/accounts.csv`, written by `make reset` (random passwords,
kept on later resets, never committed). The database stores only PBKDF2 hashes.

Other commands:

| Command | Does |
|---|---|
| `make test` | 53 backend tests: every transition, forbidden transitions, the engines, privacy, login, the full happy path |
| `make e2e` | browser end-to-end tests (Playwright): project life cycle (21 checks), client requests (8), users (8), languages (11), live notifications (7); needs `make demo` running and a fresh database |
| `make simulate` | the December experiment: 100 seeds, CSV and charts in `simulation/out/` |

## Languages

The whole platform (staff screens, client portal, assistant, server messages) is in **French and English**.
Use the FR / EN switch in the top bar; the choice is kept in the browser, and French is the default for
French-language browsers. Translations are in `frontend/src/i18n/`; `node scripts/i18n_crawl.cjs` (dev
server running) visits every screen in French and lists any text still missing.

## From request to running system

Client request (portal, phone or office) → manager acceptance → site visit (≤ 100 km) or online assistant →
automatic sizing (M8) → technical approval → **quotation** (M9: price, savings, payback; cash, bank loan or
PROSOL Elec) → client signs online → project → **STEG / ANME file** (submitted, approval; no warehouses before
it) → warehouses, dispatch, gate → crew on site (departure and arrival times, before photo within 30 min of
arrival, after photo, **electrical tests**) → **STEG reception and meter** → final check → after-sales.
Notifications are live and open the item they are about. Quotation prices are editable constants (admin page).

## People (HR)

The app times every field commitment itself: departure from the warehouse (planned departure), before photo
(within 30 min of arrival), site visit (survey sent after the planned visit), cart preparation. No manual entry.
Engine M11 gives each employee a score (share on time, minus a penalty for the average delay) and applies the
HR rules: N on time in a row, punctual month (X% or more), N late in a month (warning). Rules are added on the
People page; each award is proposed to HR, and an approved bonus is sent to finance for the payroll. Employees
see their own score and run on their screen. Margins and score settings are on the Settings page.

## Client portal

- Request an installation: http://localhost:5173/request
- Track a request: http://localhost:5173/track (sample codes: SFX7Q2M9KA, THY9C3L5WD, MDN2H7P4QE, SKE5V1R8MF, AGR3K6W2ZT)
- AI checks of bills and photos need `GROQ_API_KEY` in `.env`; without it, rule checks apply.

## Code map

| Part | Where |
|---|---|
| API (FastAPI) | `backend/app/routers/` |
| State machine | `backend/app/state_machine.py` |
| Engines: M1 compatibility, M2 ranking, M3 dispatch, M4 forecast, M5 analytics, M8 sizing | `backend/app/engines/` |
| Requests, assistant, AI checks | `backend/app/services/requests_flow.py`, `chatbot.py`, `llm.py` |
| Hardware messages (shelf, gate, tower) | `backend/app/services/hardware.py` |
| Constants | `backend/app/constants.py` |
| Seed data and history | `data/seed/`, `backend/app/seed.py`, `scripts/seed_history.py` |
| Frontend (React) | `frontend/src/` |
| Simulation | `simulation/run.py` |
