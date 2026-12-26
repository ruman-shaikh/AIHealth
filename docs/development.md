# Development guide

## Request flow

The [hospital workspace](../examples/hospital) uses the same session and frontend but routes clinical operations to local Medplum. The account model, SQL data and inference endpoints described below apply to the clinic example.

The browser connects to nginx. The web server serves the single-page application and proxies same-origin requests under /api to Express. Only Express can access the interactive user sessions. PostgreSQL holds patient assignments, appointments, observations, tasks and timeline events. The Python model service receives structured measurements for individual inference requests and does not store them.

A session expires after 30 minutes. The browser holds an HTTP-only, SameSite cookie. PostgreSQL holds a digest of the session token. Express resolves the patient panel for each request. The clinician has access to assigned records. A patient has access to one record and cannot change the schedule or see internal staff tasks. The demo has fixed identities and is unsuitable for a production deployment.

## API

Send JSON and the header `X-AIHealth: web` for writes. Retain the session cookie. Supply dates as YYYY-MM-DD and times as HH:mm in UTC.

| Request | Contract |
| --- | --- |
| GET /api/session | Current user and demo mode |
| POST /api/login | actor (doctor or patient), password when required. The other actor is a demo-only incomplete record. |
| POST /api/logout | Empty JSON object. Revokes the session. |
| GET /api/workspace | Scoped patient directory, schedule, worklist and current date |
| GET /api/records/{id} | Measurements, weekly observations and visible timeline entries |
| POST /api/tasks | patient, title, due, priority (High, Normal or Low) |
| PATCH /api/tasks/{id} | done (boolean). Repeated transitions return 409. |
| POST /api/visits | patient, reason, date, time. A visit holds a 30 minute slot and an overlapping active visit is rejected. |
| PATCH /api/visits/{id} | status (Checked in, Completed or Cancelled). Future visits can only be cancelled. |
| GET /api/models | Features, scores and confusion matrices for every condition |
| POST /api/records/{id}/predict/{task} | Empty JSON object. Choose ckd, heart, liver or diabetes. Missing inputs suppress prediction. |

## Local development without Compose

Use Node 22, Python 3.12 and PostgreSQL 16. Create an empty local development database. Set PGHOST, PGPORT, PGDATABASE, PGUSER and PGPASSWORD for the PostgreSQL tools and Node process. Do not point the test suite at a shared database. The schema loads only into an empty database, so recreate the database after a schema change. With Compose, `docker compose down -v` does this and deletes the local records.

```sh
psql -v ON_ERROR_STOP=1 -f database/schema.sql
psql -v ON_ERROR_STOP=1 -f examples/clinic/seed.sql
python -m venv .venv
source .venv/bin/activate
python -m pip install -r models/requirements.txt
python models/download_data.py
python -m unittest discover -s models
python models/app.py
```

In a second terminal with the database settings, start Express.

```sh
cd backend
npm ci
npm test
npm run build
DEMO_MODE=true npm start
```

In a third terminal, start the web app.

```sh
cd frontend
npm ci
npm test
npm run build
npm run dev
```

Vite forwards /api to port 4000. Express calls the model service at 127.0.0.1 on port 5050 by default. Override ML_URL for a different internal address. Keep these development processes local. The stack does not implement enterprise identity management, audit retention policies or clinical safety controls.
