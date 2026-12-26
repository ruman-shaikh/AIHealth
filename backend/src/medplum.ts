import type * as R4 from 'fhir/r4';
import { Router } from 'express';
import { z } from 'zod';
import { task, visit, visitStatus } from './validation';

const system = 'https://aihealth.example/simulation';
const tag = { system, code: 'hospital' };
const meta = { tag: [tag] };
const tagged = (r: R4.Resource) =>
  r.meta?.tag?.some((t) => t.system === system && t.code === tag.code);
const today = () => new Date().toISOString().slice(0, 10);
const slot = 1800000; // A visit occupies 30 minutes.
const id = z.string().uuid();
const fail = (status: number) => {
  throw Object.assign(Error('FHIR request failed'), { status });
};
export type Connection = { url: string; clientId: string; secret: string };

class Medplum {
  private token = '';
  private expires = 0;
  constructor(private config: Connection) {
    const url = new URL(config.url);
    if (
      !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ||
      !['http:', 'https:'].includes(url.protocol) ||
      !config.clientId ||
      !config.secret
    )
      throw Error('Configure an isolated local Medplum server and client credentials');
  }
  async send<T>(path: string, body?: R4.Resource, unique?: string): Promise<T> {
    if (Date.now() >= this.expires) {
      const r = await fetch(this.config.url + '/oauth2/token', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: this.config.clientId,
          client_secret: this.config.secret,
        }),
      });
      if (!r.ok) fail(502);
      const auth = await r.json();
      this.token = auth.access_token;
      this.expires = Date.now() + 1000 * (auth.expires_in - 30);
    }
    const version = body?.meta?.versionId;
    if (body?.id && !version) fail(409);
    const r = await fetch(this.config.url + '/fhir/R4/' + path, {
      method: body?.id ? 'PUT' : body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: 'Bearer ' + this.token,
        'Content-Type': 'application/fhir+json',
        ...(unique
          ? { 'If-None-Exist': new URLSearchParams({ identifier: unique }).toString() }
          : {}),
        ...(version ? { 'If-Match': 'W/"' + version + '"' } : {}),
      },
      body: body && JSON.stringify(body),
    });
    if (r.status === 401) this.expires = 0; // Revoked early: authenticate again next time.
    if (unique && r.status === 200) fail(409);
    if (!r.ok) fail([409, 412].includes(r.status) ? 409 : r.status === 404 ? 404 : 502);
    return r.json();
  }
  async search<T extends R4.FhirResource>(
    type: T['resourceType'],
    query: Record<string, string | string[]> = {},
  ) {
    const rows: T[] = [];
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      for (const item of Array.isArray(value) ? value : [value]) params.append(key, item);
    params.append('_tag', system + '|hospital');
    params.append('_count', '200');
    params.append('_sort', '_lastUpdated'); // Pages are only stable with an order.
    let path = type + '?' + params;
    while (path) {
      const page = await this.send<R4.Bundle<T>>(path);
      if (page.type !== 'searchset') fail(502);
      for (const { resource } of page.entry || []) {
        if (resource && resource.resourceType === type && tagged(resource)) rows.push(resource);
      }
      const next = page.link?.find((l) => l.relation === 'next');
      path = next ? type + new URL(next.url, this.config.url).search : '';
    }
    return rows;
  }
  async read<T extends R4.Resource>(type: T['resourceType'], key: string) {
    const resource = await this.send<T>(type + '/' + id.parse(key));
    if (resource.resourceType !== type || !tagged(resource)) fail(404);
    return resource;
  }
}

const label = (code?: R4.CodeableConcept) =>
  code?.text || code?.coding?.[0]?.display || code?.coding?.[0]?.code;
function observation(o: R4.Observation | R4.ObservationComponent): string {
  const q = o.valueQuantity;
  return [label(o.code), q?.value, q?.unit, label(o.valueCodeableConcept), o.valueString]
    .filter((v) => v !== undefined)
    .join(' ');
}
async function chart(client: Medplum, patient: string) {
  const ref = 'Patient/' + patient;
  const results = await Promise.all(
    (
      [
        'Encounter',
        'Condition',
        'MedicationRequest',
        'Observation',
        'Procedure',
        'Claim',
        'Immunization',
      ] as const
    ).map((type) =>
      client.search<
        | R4.Encounter
        | R4.Condition
        | R4.MedicationRequest
        | R4.Observation
        | R4.Procedure
        | R4.Claim
        | R4.Immunization
      >(type, { patient: ref }),
    ),
  );
  return results
    .flat()
    .filter((r) => ('patient' in r ? r.patient : r.subject)?.reference === ref)
    .map((r) => {
      const event = (date?: string, text?: string) => ({
        id: r.id,
        recorded: date || '',
        category: r.resourceType,
        summary: text || r.resourceType,
      });
      switch (r.resourceType) {
        case 'Encounter':
          return event(r.period?.start, label(r.type?.[0]) || r.class.code);
        case 'Condition':
          return event(r.onsetDateTime || r.recordedDate, label(r.code));
        case 'MedicationRequest':
          return event(
            r.authoredOn,
            (label(r.medicationCodeableConcept) || 'Medication') + ' · ' + r.status,
          );
        case 'Observation':
          return event(
            r.effectiveDateTime,
            [observation(r), ...(r.component || []).map(observation)].join(' · '),
          );
        case 'Procedure':
          return event(r.performedPeriod?.start || r.performedDateTime, label(r.code));
        case 'Immunization':
          return event(r.occurrenceDateTime, label(r.vaccineCode));
        case 'Claim':
          return event(
            r.created,
            [label(r.type), r.total?.value, r.total?.currency].filter((v) => v != null).join(' '),
          );
      }
    })
    .sort((a, b) => b.recorded.localeCompare(a.recorded));
}

const visitLabels: Record<string, string> = {
  booked: 'Scheduled',
  'checked-in': 'Checked in',
  fulfilled: 'Completed',
  cancelled: 'Cancelled',
  noshow: 'No show',
};
const dropped = ['cancelled', 'rejected', 'failed', 'entered-in-error'];
const priorities: Record<string, string> = { urgent: 'High', routine: 'Normal' };
function person(p: R4.Patient) {
  const name = p.name?.[0];
  const end = (p.deceasedDateTime || today()).slice(0, 10);
  const birth = p.birthDate || '';
  return {
    id: p.id!,
    name: name?.text || [...(name?.given || []), name?.family].join(' ') || 'Unknown',
    sex: p.gender || 'unknown',
    dob: birth,
    phone: p.telecom?.find((t) => t.system === 'phone')?.value || '—',
    deceased: !!(p.deceasedDateTime || p.deceasedBoolean),
    age: birth
      ? Number(end.slice(0, 4)) - Number(birth.slice(0, 4)) - Number(end.slice(5) < birth.slice(5))
      : null,
  };
}

export function hospital(config: Connection) {
  const client = new Medplum(config);
  const router = Router();
  router.use((req, res, next) => {
    if (res.locals.actor !== 'doctor') return res.sendStatus(403);
    next();
  });
  router.get('/workspace', async (req, res) => {
    const patients = (await client.search<R4.Patient>('Patient'))
      .map(person)
      .sort((a, b) => a.name.localeCompare(b.name));
    const panel = new Set(patients.map((p) => 'Patient/' + p.id));
    const tasks = (await client.search<R4.Task>('Task'))
      .filter((t) => panel.has(t.for?.reference || '') && !dropped.includes(t.status))
      .map((t) => ({
        id: t.id,
        patient: t.for!.reference!.slice(8),
        title: t.description,
        priority:
          t.extension?.find((e) => e.url === system + '/priority')?.valueString ||
          priorities[t.priority || ''] ||
          'Normal',
        due: t.restriction?.period?.end?.slice(0, 10) || '',
        completed: t.status === 'completed' ? t.lastModified : null,
      }))
      .sort((a, b) => a.due.localeCompare(b.due));
    const visits = (await client.search<R4.Appointment>('Appointment'))
      .filter(
        (v) =>
          v.start &&
          v.status !== 'entered-in-error' &&
          panel.has(v.participant[0]?.actor?.reference || ''),
      )
      .map((v) => ({
        id: v.id,
        patient: v.participant[0].actor!.reference!.slice(8),
        reason: v.description,
        status: visitLabels[v.status] || v.status,
        date: v.start!.slice(0, 10),
        time: v.start!.slice(11, 16),
      }))
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    res.json({ hospital: true, patients, tasks, visits, today: today() });
  });
  router.get('/records/:id', async (req, res) => {
    const patient = await client.read<R4.Patient>('Patient', req.params.id);
    res.json({ events: await chart(client, patient.id!), measurements: {}, labs: [] });
  });
  // Work for a patient who has died can be closed but not started.
  async function eligible(key: string, closing = false) {
    const patient = await client.read<R4.Patient>('Patient', key);
    if (!closing && (patient.deceasedDateTime || patient.deceasedBoolean)) fail(409);
    return { reference: 'Patient/' + key };
  }
  router.post('/tasks', async (req, res) => {
    const t = task.parse(req.body);
    const body: R4.Task = {
      resourceType: 'Task',
      meta,
      status: 'requested',
      intent: 'order',
      description: t.title,
      priority: t.priority === 'High' ? 'urgent' : 'routine',
      extension: [{ url: system + '/priority', valueString: t.priority }],
      for: await eligible(t.patient),
      restriction: { period: { end: t.due } },
      authoredOn: new Date().toISOString(),
    };
    const result = await client.send<R4.Task>('Task', body);
    res.json({ id: result.id, patient: t.patient });
  });
  router.patch('/tasks/:id', async (req, res) => {
    const { done } = z.object({ done: z.boolean() }).parse(req.body);
    const t = await client.read<R4.Task>('Task', req.params.id);
    await eligible(t.for?.reference?.replace(/^Patient\//, '') || '', done);
    if ((t.status === 'completed') === done || dropped.includes(t.status)) fail(409);
    t.status = done ? 'completed' : 'requested';
    t.lastModified = new Date().toISOString();
    await client.send('Task/' + t.id, t);
    res.sendStatus(204);
  });
  router.post('/visits', async (req, res) => {
    const v = visit.parse(req.body);
    const start = v.date + 'T' + v.time + ':00Z';
    const actor = await eligible(v.patient);
    if (v.date < today()) fail(409);
    // Every visit is one slot long, so anything starting within a slot either side overlaps.
    // FHIR cannot express this as a constraint, so this reads before it writes and a
    // simultaneous booking can still pass; the conditional create below still holds the
    // exact start time.
    const clashes = await client.search<R4.Appointment>('Appointment', {
      date: [
        'gt' + new Date(Date.parse(start) - slot).toISOString(),
        'lt' + new Date(Date.parse(start) + slot).toISOString(),
      ],
    });
    if (clashes.some((a) => a.status !== 'cancelled')) fail(409);
    const body: R4.Appointment = {
      resourceType: 'Appointment',
      meta,
      identifier: [{ system: system + '/slot', value: start }],
      status: 'booked',
      start,
      end: new Date(Date.parse(start) + slot).toISOString(),
      description: v.reason,
      participant: [{ actor, status: 'accepted' }],
    };
    const result = await client.send<R4.Appointment>(
      'Appointment',
      body,
      system + '/slot|' + start,
    );
    res.json({ id: result.id, patient: v.patient });
  });
  router.patch('/visits/:id', async (req, res) => {
    const { status } = visitStatus.parse(req.body);
    const v = await client.read<R4.Appointment>('Appointment', req.params.id);
    await eligible(
      v.participant[0]?.actor?.reference?.replace(/^Patient\//, '') || '',
      status !== 'Checked in',
    );
    if (
      !['booked', 'checked-in'].includes(v.status) ||
      (status !== 'Cancelled' &&
        (v.start!.slice(0, 10) > today() || (v.status === 'booked') !== (status === 'Checked in')))
    )
      fail(409);
    v.status =
      status === 'Cancelled' ? 'cancelled' : status === 'Completed' ? 'fulfilled' : 'checked-in';
    if (v.status === 'cancelled') delete v.identifier;
    await client.send('Appointment/' + v.id, v);
    res.sendStatus(204);
  });
  // Never fall through to clinic data or send unmapped FHIR values to the models.
  router.use((req, res, next) =>
    req.path === '/models' && req.method === 'GET' ? next() : res.sendStatus(404),
  );
  return router;
}
