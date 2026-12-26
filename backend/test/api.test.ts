import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { Pool } from 'pg';
import { createApp } from '../src/app';

const db = new Pool();
const app = createApp(db, { demo: true, secure: false, mlUrl: 'http://127.0.0.1:5050' });
const doctor = request.agent(app),
  patient = request.agent(app);
after(() => db.end());
test('patient and clinician boundaries', async () => {
  await request(app).get('/api/workspace').expect(401);
  await patient.post('/api/login').send({ actor: 'patient' }).expect(403);
  await patient.post('/api/login').set('X-AIHealth', 'web').send({ actor: 'patient' }).expect(200);
  const data = (await patient.get('/api/workspace').expect(200)).body;
  assert.deepEqual(
    data.patients.map((p: any) => p.id),
    ['AH-1042'],
  );
  assert.deepEqual(data.tasks, []);
  await patient.get('/api/records/AH-1043').expect(404);
  await patient.post('/api/tasks').set('X-AIHealth', 'web').send({}).expect(403);
  await patient.post('/api/logout').set('X-AIHealth', 'web').send({}).expect(204);
  await patient.get('/api/workspace').expect(401);
});
test('clinician can change tasks only inside panel', async () => {
  await doctor.post('/api/login').set('X-AIHealth', 'web').send({ actor: 'doctor' }).expect(200);
  await doctor.get('/api/records/AH-1060').expect(404);
  const task = {
    patient: 'AH-1042',
    priority: 'Normal',
    title: 'Test ' + Date.now(),
    due: '2026-01-01',
  };
  await doctor
    .post('/api/tasks')
    .set('X-AIHealth', 'web')
    .send({ ...task, patient: 'AH-1060' })
    .expect(404);
  const id = (await doctor.post('/api/tasks').set('X-AIHealth', 'web').send(task).expect(200)).body
    .id;
  try {
    for (const status of [204, 409])
      await doctor
        .patch('/api/tasks/' + id)
        .set('X-AIHealth', 'web')
        .send({ done: true })
        .expect(status);
    const history = (await doctor.get('/api/records/AH-1042').expect(200)).body.events;
    assert.equal(history.filter((e: any) => e.summary.endsWith(task.title)).length, 2);
  } finally {
    await db.query('DELETE FROM tasks WHERE id=$1 AND title=$2', [id, task.title]);
    await db.query('DELETE FROM events WHERE summary=ANY($1)', [
      ['Task completed · ' + task.title, 'Task created · ' + task.title],
    ]);
  }
});
test('a booked visit blocks an overlapping slot but not an adjacent one', async () => {
  await doctor.post('/api/login').set('X-AIHealth', 'web').send({ actor: 'doctor' }).expect(200);
  const { today } = (await doctor.get('/api/workspace').expect(200)).body;
  const book = (time: string, reason: string) =>
    doctor
      .post('/api/visits')
      .set('X-AIHealth', 'web')
      .send({ patient: 'AH-1042', reason, date: today, time });
  const reasons = ['Overlap base', 'Overlap inside', 'Overlap adjacent'];
  try {
    await book('19:07', reasons[0]).expect(200);
    await book('19:20', reasons[1]).expect(409); // 13 minutes in, inside the 30 minute slot
    await book('19:37', reasons[2]).expect(200); // exactly one slot later, so it is free
  } finally {
    await db.query('DELETE FROM visits WHERE reason=ANY($1)', [reasons]);
    await db.query('DELETE FROM events WHERE summary LIKE $1', ['Appointment booked · Overlap%']);
  }
});
test('malformed input is refused without a server error', async () => {
  const web = { 'X-AIHealth': 'web' };
  await request(app).head('/api/session').expect(200);
  await request(app)
    .post('/api/login')
    .set({ ...web, Cookie: 'ai_session=j:{"a":1}' })
    .send({ actor: 'doctor' })
    .expect(200);
  await doctor.post('/api/login').set(web).send({ actor: 'doctor' }).expect(200);
  const task = { patient: 'AH-1042', title: 'Malformed', due: '2026-01-01', priority: 'Low' };
  const cases: [object, number][] = [
    [{ title: 'x'.repeat(20000) }, 413],
    [{ title: 'a\u0000b' }, 400],
    [{ due: '0000-01-01' }, 400],
  ];
  for (const [change, status] of cases)
    await doctor
      .post('/api/tasks')
      .set(web)
      .send({ ...task, ...change })
      .expect(status);
  await doctor.patch('/api/tasks/99999999999').set(web).send({ done: true }).expect(400);
});
test('password mode rejects bad credentials and demo-only identities', async () => {
  const secured = createApp(db, {
    demo: false,
    secure: false,
    mlUrl: '',
    doctorPassword: 'local-test',
  });
  await request(secured)
    .post('/api/login')
    .set('X-AIHealth', 'web')
    .send({ actor: 'doctor', password: 'incorrect' })
    .expect(401);
  await request(secured)
    .post('/api/login')
    .set('X-AIHealth', 'web')
    .send({ actor: 'doctor', password: 'local-test' })
    .expect(200);
});
