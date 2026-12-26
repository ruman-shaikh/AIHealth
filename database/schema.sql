BEGIN;
CREATE TABLE patients (
  id text PRIMARY KEY, name text NOT NULL, dob date NOT NULL, sex text NOT NULL,
  phone text NOT NULL, clinician text NOT NULL, measurements jsonb NOT NULL,
  CONSTRAINT record_object CHECK (jsonb_typeof(measurements) = 'object')
);
CREATE TABLE sessions (
  digest text PRIMARY KEY, actor text NOT NULL, expires timestamptz NOT NULL
);
CREATE TABLE visits (
  id serial PRIMARY KEY, patient text REFERENCES patients NOT NULL, scheduled timestamp NOT NULL,
  reason text NOT NULL, status text NOT NULL CHECK (status IN ('Scheduled','Checked in','Completed','Cancelled'))
);
CREATE TABLE observations (
  patient text REFERENCES patients, taken date, glucose integer NOT NULL,
  pressure integer NOT NULL, creatinine numeric NOT NULL, PRIMARY KEY(patient,taken)
);
CREATE TABLE tasks (
  id serial PRIMARY KEY, patient text REFERENCES patients NOT NULL, title text NOT NULL,
  due date NOT NULL, priority text NOT NULL CHECK(priority IN ('High','Normal','Low')),
  completed timestamptz, created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE events (
  id serial PRIMARY KEY, patient text REFERENCES patients NOT NULL, actor text NOT NULL,
  summary text NOT NULL, recorded timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX ON events(patient,recorded DESC);
CREATE INDEX ON visits(scheduled);
CREATE INDEX ON tasks(due) WHERE completed IS NULL;
COMMIT;
-- A visit occupies a 30 minute slot. The database rejects any overlapping active visit, so
-- two concurrent bookings cannot double book a clinician.
ALTER TABLE visits ADD CONSTRAINT reserved_slot
  EXCLUDE USING gist (tsrange(scheduled, scheduled + interval '30 minutes') WITH &&)
  WHERE (status <> 'Cancelled');
