import { hospital, Connection } from './medplum';
import { task, visit, visitStatus } from './validation';
import express, { ErrorRequestHandler, Request } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z, ZodError } from 'zod';

const roles = z.enum(['doctor', 'patient', 'other']);
const login = z.object({ actor: roles, password: z.string().max(512).default('') });
const cookie = 'ai_session';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
// cookie-parser turns a "j:" value into an object, so only accept strings.
const session = (req: Request) =>
  typeof req.cookies[cookie] === 'string' ? digest(req.cookies[cookie]) : '';
const actors = {
  doctor: { role: 'doctor', name: 'Dr. Sarah Chen', patient: null },
  patient: { role: 'patient', name: 'Olivia Bennett', patient: 'AH-1042' },
  other: { role: 'patient', name: 'Maya Torres', patient: 'AH-1046' },
};
type Settings = {
  demo: boolean;
  secure: boolean;
  mlUrl: string;
  medplum?: Connection;
  doctorPassword?: string;
  patientPassword?: string;
};

export function createApp(db: Pool, settings: Settings) {
  const app = express();
  app.use(helmet(), cookieParser(), express.json({ limit: '16kb' }));
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (
      !['GET', 'HEAD'].includes(req.method) &&
      (!req.is('application/json') || req.get('X-AIHealth') !== 'web')
    ) {
      res.sendStatus(403);
      return;
    }
    next();
  });
  app.get('/api/session', async (req, res) => {
    const actor = await identify(req);
    res.json({
      user: actor ? actors[actor] : null,
      demo: settings.demo,
      hospital: !!settings.medplum,
    });
  });
  async function identify(req: Request) {
    const { rows } = await db.query(
      'SELECT actor FROM sessions WHERE digest=$1 AND expires>now()',
      [session(req)],
    );
    const actor = rows.length ? roles.parse(rows[0].actor) : null;
    return settings.medplum && actor !== 'doctor' ? null : actor;
  }
  app.post('/api/login', async (req, res) => {
    const { actor, password } = login.parse(req.body);
    if (settings.medplum && actor !== 'doctor') return res.sendStatus(403);
    const expected = actor === 'doctor' ? settings.doctorPassword : settings.patientPassword;
    if (
      !settings.demo &&
      (actor === 'other' ||
        !expected ||
        !timingSafeEqual(Buffer.from(digest(password)), Buffer.from(digest(expected))))
    ) {
      res.sendStatus(401);
      return;
    }
    const token = randomBytes(32).toString('hex');
    await db.query('DELETE FROM sessions WHERE expires<=now() OR digest=$1', [session(req)]);
    await db.query("INSERT INTO sessions VALUES($1,$2,now()+interval '30 minutes')", [
      digest(token),
      actor,
    ]);
    res.cookie(cookie, token, {
      httpOnly: true,
      secure: settings.secure,
      sameSite: 'strict',
      maxAge: 1800000,
    });
    res.json({ user: actors[actor], demo: settings.demo, hospital: !!settings.medplum });
  });
  app.post('/api/logout', async (req, res) => {
    await db.query('DELETE FROM sessions WHERE digest=$1', [session(req)]);
    res.clearCookie(cookie).sendStatus(204);
  });
  app.use('/api', async (req, res, next) => {
    const actor = await identify(req);
    if (!actor) {
      res.sendStatus(401);
      return;
    }
    res.locals.actor = actor;
    next();
  });
  if (settings.medplum) app.use('/api', hospital(settings.medplum));
  app.use('/api', async (req, res, next) => {
    if (settings.medplum) return next();
    const actor = roles.parse(res.locals.actor);
    const user = actors[actor];
    const { rows } = await db.query(
      user.role === 'doctor'
        ? 'SELECT id FROM patients WHERE clinician=$1'
        : 'SELECT id FROM patients WHERE id=$1',
      [user.patient || actor],
    );
    res.locals.ids = rows.map((r) => r.id);
    next();
  });
  app.get('/api/workspace', async (req, res) => {
    const values = [res.locals.ids];
    const [people, visits, tasks, clock] = await Promise.all([
      db.query(
        'SELECT id,name,sex,phone,dob::text,extract(year from age(dob))::int AS age FROM patients WHERE id=ANY($1) ORDER BY name',
        values,
      ),
      db.query(
        "SELECT id,patient,reason,status,to_char(scheduled,'YYYY-MM-DD') AS date, to_char(scheduled,'HH24:MI') AS time FROM visits WHERE patient=ANY($1) ORDER BY scheduled,id",
        values,
      ),
      res.locals.actor === 'doctor'
        ? db.query(
            'SELECT id,patient,title,priority,due::text,completed FROM tasks WHERE patient=ANY($1) ORDER BY due,id',
            values,
          )
        : { rows: [] },
      db.query('SELECT current_date::text AS today'),
    ]);
    res.json({
      patients: people.rows,
      visits: visits.rows,
      tasks: tasks.rows,
      today: clock.rows[0].today,
    });
  });
  async function models(path: string, body?: unknown) {
    const r = await fetch(settings.mlUrl + path, {
      signal: AbortSignal.timeout(12000),
      ...(body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {}),
    });
    if (!r.ok) throw new Error('Model request failed');
    return r.json();
  }
  app.get('/api/models', async (req, res) => {
    try {
      res.json(await models('/models'));
    } catch {
      res.sendStatus(503);
    }
  });
  app.use('/api/records/:id', (req, res, next) => {
    if (!res.locals.ids.includes(req.params.id)) {
      res.sendStatus(404);
      return;
    }
    next();
  });
  async function measurements(id: string) {
    const { rows } = await db.query(
      'SELECT measurements,extract(year from age(dob))::int AS age FROM patients WHERE id=$1',
      [id],
    );
    return { ...rows[0].measurements, age: rows[0].age };
  }
  app.get('/api/records/:id', async (req, res) => {
    const id = req.params.id,
      values = [id];
    const labs = await db.query(
      'SELECT taken::text,glucose,pressure,creatinine::float FROM observations WHERE patient=$1 ORDER BY taken',
      values,
    );
    const events = await db.query(
      "SELECT id,summary,recorded FROM events WHERE patient=$1 AND ($2 OR actor='system') ORDER BY recorded DESC",
      [id, res.locals.actor === 'doctor'],
    );
    res.json({ labs: labs.rows, events: events.rows, measurements: await measurements(id) });
  });
  app.post('/api/records/:id/predict/:task', async (req, res) => {
    const key = z.enum(['ckd', 'heart', 'liver', 'diabetes']).parse(req.params.task);
    const input = await measurements(req.params.id);
    try {
      res.json(await models('/predict/' + key, input));
    } catch {
      res.sendStatus(503);
    }
  });
  app.use('/api', (_, res, next) => {
    if (res.locals.actor !== 'doctor') {
      res.sendStatus(403);
      return;
    }
    next();
  });
  // Each mutation and its timeline entry commit together.
  async function change(res: express.Response, sql: string, values: unknown[], summary: string) {
    const { rows } = await db.query(
      `WITH changed AS (${sql} RETURNING id,patient),
     history AS (INSERT INTO events(patient,actor,summary) SELECT patient,'doctor',$${values.length + 1} FROM changed)
     SELECT * FROM changed`,
      [...values, summary],
    );
    if (!rows.length) {
      res.sendStatus(409);
      return;
    }
    res.json(rows[0]);
  }
  app.post('/api/tasks', async (req, res) => {
    const t = task.parse(req.body);
    if (!res.locals.ids.includes(t.patient)) {
      res.sendStatus(404);
      return;
    }
    await change(
      res,
      'INSERT INTO tasks(patient,title,due,priority) VALUES($1,$2,$3,$4)',
      [t.patient, t.title, t.due, t.priority],
      'Task created · ' + t.title,
    );
  });
  app.patch('/api/tasks/:id', async (req, res) => {
    const { done } = z.object({ done: z.boolean() }).parse(req.body);
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const { rows } = await db.query(
      `WITH changed AS (
     UPDATE tasks SET completed=CASE WHEN $1 THEN now() ELSE NULL END
     WHERE id=$2 AND patient=ANY($3) AND (completed IS NULL)=$1 RETURNING id,patient,title)
     INSERT INTO events(patient,actor,summary) SELECT patient,'doctor',$4 || title FROM changed RETURNING id`,
      [done, id, res.locals.ids, done ? 'Task completed · ' : 'Task reopened · '],
    );
    res.sendStatus(rows.length ? 204 : 409);
  });
  app.post('/api/visits', async (req, res) => {
    const v = visit.parse(req.body);
    if (!res.locals.ids.includes(v.patient)) {
      res.sendStatus(404);
      return;
    }
    await change(
      res,
      "INSERT INTO visits(patient,scheduled,reason,status) SELECT $1,$2::timestamp,$3,'Scheduled' WHERE $2::timestamp>=current_date",
      [v.patient, v.date + ' ' + v.time, v.reason],
      'Appointment booked · ' + v.reason + ' · ' + v.date + ' ' + v.time,
    );
  });
  app.patch('/api/visits/:id', async (req, res) => {
    const { status } = visitStatus.parse(req.body);
    const id = z.coerce.number().positive().int().parse(req.params.id);
    await change(
      res,
      `UPDATE visits SET status=$1 WHERE id=$2 AND patient=ANY($3) AND
    (status='Scheduled' AND $1 IN ('Checked in','Cancelled') OR status='Checked in' AND $1 IN ('Completed','Cancelled'))
    AND ($1='Cancelled' OR scheduled::date<=current_date)`,
      [status, id, res.locals.ids],
      'Visit updated · ' + status,
    );
  });
  const errors: ErrorRequestHandler = (err, req, res, next) => {
    // Body parser and FHIR failures carry a status. The rest are PostgreSQL codes:
    // number, date or character out of range, then unique and overlap violations.
    const status =
      err instanceof ZodError || ['22003', '22007', '22008', '22021'].includes(err.code)
        ? 400
        : ['23505', '23P01'].includes(err.code)
          ? 409
          : (err.status ?? 500);
    if (status === 500) console.error('Request failed', err.code || err.name);
    res.sendStatus(status);
  };
  app.use(errors);
  return app;
}
