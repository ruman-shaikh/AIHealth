import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { Pool } from 'pg';
import { createApp } from '../src/app';

test(
  'local Medplum hospital graph and workflow round trip',
  { skip: process.env.HOSPITAL_TEST !== 'true' },
  async () => {
    const db = new Pool();
    try {
      const api = request.agent(
        createApp(db, {
          demo: true,
          secure: false,
          mlUrl: '',
          medplum: {
            url: process.env.MEDPLUM_URL!,
            clientId: process.env.MEDPLUM_CLIENT_ID!,
            secret: process.env.MEDPLUM_CLIENT_SECRET!,
          },
        }),
      );
      const post = (path: string) => api.post('/api/' + path).set('X-AIHealth', 'web');
      const patch = (path: string) => api.patch('/api/' + path).set('X-AIHealth', 'web');
      const workspace = async () => (await api.get('/api/workspace').expect(200)).body;
      await api.get('/api/workspace').expect(401);
      await post('login').send({ actor: 'patient' }).expect(403);
      await post('login').send({ actor: 'doctor' }).expect(200);
      const { patients, today, visits: existing } = await workspace();
      assert.ok(patients.length > 0);
      const patient = patients.find((p: { deceased: boolean }) => !p.deceased).id;
      const record = (await api.get('/api/records/' + patient).expect(200)).body;
      assert.ok(record.events.some((e: { category: string }) => e.category === 'Encounter'));
      await post('records/' + patient + '/predict/ckd')
        .send({})
        .expect(404);
      await api.get('/api/records/00000000-0000-4000-8000-000000000000').expect(404);
      const task = (
        await post('tasks')
          .send({ patient, title: 'Review encounter', due: today, priority: 'Low' })
          .expect(200)
      ).body.id;
      await patch('tasks/' + task)
        .send({ done: true })
        .expect(204);
      await patch('tasks/' + task)
        .send({ done: true })
        .expect(409);
      // A free start is at least one slot away from every active visit today.
      const slot = 1800000;
      const booked = (existing as { date: string; time: string; status: string }[])
        .filter((v) => v.date === today && v.status !== 'Cancelled')
        .map((v) => Date.parse(today + 'T' + v.time + ':00Z'));
      const time = Array.from({ length: 1440 }, (_, i) =>
        new Date(i * 60000).toISOString().slice(11, 16),
      ).find((candidate) => {
        const start = Date.parse(today + 'T' + candidate + ':00Z');
        return booked.every((taken) => Math.abs(taken - start) >= slot);
      });
      assert.ok(time, 'no free slot left today');
      const visit = (
        await post('visits').send({ patient, reason: 'Follow up', date: today, time }).expect(200)
      ).body.id;
      await post('visits')
        .send({ patient, reason: 'Double booking', date: today, time })
        .expect(409);
      const overlapping = new Date(Date.parse(today + 'T' + time + ':00Z') + 13 * 60000)
        .toISOString()
        .slice(11, 16);
      await post('visits')
        .send({ patient, reason: 'Overlapping', date: today, time: overlapping })
        .expect(409);
      await patch('visits/' + visit)
        .send({ status: 'Completed' })
        .expect(409);
      await patch('visits/' + visit)
        .send({ status: 'Checked in' })
        .expect(204);
      await patch('visits/' + visit)
        .send({ status: 'Completed' })
        .expect(204);
      const after = await workspace();
      assert.ok(after.tasks.find((t: { id: string }) => t.id === task).completed);
      assert.equal(after.visits.find((v: { id: string }) => v.id === visit).status, 'Completed');

      // Changes made in Medplum by someone else must not break the workspace or trap open work.
      const base = process.env.MEDPLUM_URL!;
      const grant = await fetch(base + '/oauth2/token', {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: process.env.MEDPLUM_CLIENT_ID!,
          client_secret: process.env.MEDPLUM_CLIENT_SECRET!,
        }),
      });
      const { access_token } = (await grant.json()) as { access_token: string };
      const edit = async (path: string, change: object) => {
        const url = base + '/fhir/R4/' + path;
        const headers = {
          Authorization: 'Bearer ' + access_token,
          'Content-Type': 'application/fhir+json',
        };
        const resource = (await (await fetch(url, { headers })).json()) as object;
        const body = JSON.stringify({ ...resource, ...change });
        assert.ok((await fetch(url, { method: 'PUT', headers, body })).ok);
      };
      await edit('Appointment/' + visit, { status: 'noshow' });
      const missed = (await workspace()).visits.find((v: { id: string }) => v.id === visit);
      assert.equal(missed.status, 'No show');

      const work = { patient, title: 'Close after death', due: today, priority: 'Low' };
      const open = (await post('tasks').send(work).expect(200)).body.id;
      const future = { patient, reason: 'Cancel after death', date: '2099-01-01', time: '10:00' };
      const upcoming = (await post('visits').send(future).expect(200)).body.id;
      await edit('Patient/' + patient, { deceasedBoolean: true });
      try {
        await post('tasks').send(work).expect(409);
        await patch('tasks/' + open)
          .send({ done: true })
          .expect(204);
        await patch('visits/' + upcoming)
          .send({ status: 'Cancelled' })
          .expect(204);
      } finally {
        await edit('Patient/' + patient, { deceasedBoolean: undefined });
      }
    } finally {
      await db.end();
    }
  },
);
