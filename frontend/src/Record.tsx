import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery } from 'react-query';
import { Alert } from '@mui/material';
import {
  LineChart,
  Line,
  Tooltip,
  XAxis,
  YAxis,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { ArrowLeft, Activity, CalendarDays, ChevronRight } from 'lucide-react';
import {
  api,
  clinicalData,
  format,
  useCatalog,
  Prediction,
  get,
  RecordData,
  errorText,
} from './api';
import { AddVisit, AddTask, Avatar, Empty, Tasks, Title } from './common';

function Score({ id }: { id: string }) {
  const catalog = useCatalog();
  const [key, setKey] = useState('ckd');
  const model = catalog.data?.[key];
  const run = useMutation(
    async () => (await api.post<Prediction>('/records/' + id + '/predict/' + key, {})).data,
  );
  if (catalog.isError) return <Alert severity="error">{errorText(catalog.error)}</Alert>;
  if (!model) return <Empty>Loading models…</Empty>;
  return (
    <div className="pad">
      <div className="fields">
        <label>
          Condition
          <select
            disabled={run.isLoading}
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              run.reset();
            }}
          >
            {Object.entries(catalog.data!).map(([key, item]) => (
              <option value={key} key={key}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
        <button className="primary" disabled={run.isLoading} onClick={() => run.mutate()}>
          <Activity />
          {run.isLoading ? 'Running…' : 'Compare models'}
        </button>
      </div>
      <p>
        For education only. These models classify existing patterns and cannot predict future
        disease or diagnose a patient.
      </p>
      {run.isError && <Alert severity="error">{errorText(run.error)}</Alert>}
      {run.data &&
        (run.data.missing_or_invalid.length ? (
          <Alert severity="warning">
            Cannot score this record. Missing or invalid fields:{' '}
            {run.data.missing_or_invalid.join(', ')}
          </Alert>
        ) : (
          <div className="outcomes">
            {Object.entries(run.data.predictions).map(([label, result]) => (
              <article key={label}>
                <small>{label}</small>
                <h2>{result} class</h2>
              </article>
            ))}
          </div>
        ))}
      <details>
        <summary>Required fields ({model.features.length})</summary>
        <p>{model.features.join(', ')}</p>
      </details>
      <Link to="/models" className="more">
        View model validation <ChevronRight />
      </Link>
    </div>
  );
}

const metrics = [
  ['glucose', 'Blood glucose', 'mg/dL'],
  ['pressure', 'Systolic pressure', 'mmHg'],
  ['creatinine', 'Creatinine', 'mg/dL'],
] as const;
function Labs({ data }: { data: RecordData }) {
  const [chosen, select] = useState(0);
  const latest = data.labs[data.labs.length - 1];
  if (!latest) return <Empty>No laboratory measurements recorded.</Empty>;
  const [key, label, unit] = metrics[chosen];
  return (
    <div className="pad">
      <div className="outcomes">
        {metrics.map(([id, name, unit], i) => (
          <button key={id} onClick={() => select(i)} className={i === chosen ? 'chosen' : ''}>
            <small>{name}</small>
            <b>
              {latest[id]} <small>{unit}</small>
            </b>
          </button>
        ))}
      </div>
      <p>
        {label} · Last updated {latest.taken}
      </p>
      <div className="plot">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data.labs} margin={{ right: 24, left: -15, bottom: 6 }}>
            <CartesianGrid stroke="#ecf0f4" vertical={false} />
            <XAxis
              dataKey="taken"
              tickFormatter={(d) => format(d)}
              tickMargin={8}
              minTickGap={28}
              stroke="#9daec0"
            />
            <YAxis domain={['auto', 'auto']} tickLine={false} axisLine={false} />
            <Tooltip />
            <Line
              isAnimationActive={false}
              type="monotone"
              dataKey={key}
              name={label}
              unit={' ' + unit}
              stroke="#06988c"
              strokeWidth={3}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details>
        <summary>All structured fields</summary>
        <div className="values">
          {Object.entries(data.measurements).map(([field, val]) => (
            <span key={field}>
              {field.replaceAll('_', ' ')} <b>{val}</b>
            </span>
          ))}
        </div>
      </details>
    </div>
  );
}
export function RecordView() {
  const params = useParams(),
    { doctor, person, user, visits, tasks, hospital } = clinicalData();
  const id = params.id || user.patient || '';
  const patient = person(id);
  const [tab, setTab] = useState(hospital ? 'Chart' : 'Measurements');
  const data = useQuery(['record', id], () => get<RecordData>('/records/' + id), {
    enabled: !!patient,
  });
  if (!patient)
    return (
      <Empty>
        Record unavailable. <Link to="/">Back to home</Link>
      </Empty>
    );
  const timeline = [
    ...(data.data?.events || []).map((e) => ({
      stamp: e.recorded.slice(0, 16),
      summary: e.summary,
    })),
    ...visits
      .filter((v) => v.patient === id)
      .map((v) => ({ stamp: v.date + 'T' + v.time, summary: v.reason + ' · ' + v.status })),
  ].sort((a, b) => b.stamp.localeCompare(a.stamp));
  return (
    <>
      {doctor && (
        <Link to="/patients" className="more back">
          <ArrowLeft />
          Patient directory
        </Link>
      )}
      <section className="card profile">
        <Avatar name={patient.name} />
        <div className="grow">
          <h1>{patient.name}</h1>
          <p>
            {patient.id} · {patient.deceased ? 'Deceased · ' : ''}
            {patient.age ?? 'Unknown'} years · {patient.sex} · {patient.phone}
          </p>
        </div>
        {doctor && !patient.deceased && (
          <div className="actions">
            <AddVisit id={id} />
            <AddTask id={id} />
          </div>
        )}
      </section>
      <section className="card">
        <div className="tabs">
          {(hospital
            ? ['Chart', 'Tasks']
            : ['Measurements', 'Timeline', 'Analysis', ...(doctor ? ['Tasks'] : [])]
          ).map((t) => (
            <button key={t} className={t === tab ? 'selected' : ''} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>
        {data.isError ? (
          <Alert severity="error">Could not load patient record.</Alert>
        ) : !data.data ? (
          <Empty>Opening record…</Empty>
        ) : tab === 'Chart' ? (
          <Chart key={id} events={data.data.events} />
        ) : tab === 'Measurements' ? (
          <Labs data={data.data} />
        ) : tab === 'Timeline' ? (
          <div className="pad">
            {timeline.map((event, i) => (
              <div className="event" key={i}>
                <CalendarDays />
                <div>
                  {event.summary}
                  <small>{event.stamp.replace('T', ' ')} UTC</small>
                </div>
              </div>
            ))}
          </div>
        ) : tab === 'Analysis' ? (
          <Score key={id} id={id} />
        ) : (
          <Tasks tasks={tasks.filter((t) => t.patient === id)} />
        )}
      </section>
    </>
  );
}

export function Models() {
  const { data, error } = useCatalog();
  return (
    <>
      <Title text="Model validation" sub="Four datasets · Two classifiers per condition" />
      <Alert severity="info">
        Balanced accuracy averages sensitivity and specificity on one held-out split. These scores
        are not patient probabilities. No model is clinically validated.
      </Alert>
      {error ? (
        <Alert severity="error">{errorText(error)}</Alert>
      ) : (
        <div className="models">
          {Object.entries(data || {}).map(([k, m]) => (
            <section className="card pad" key={k}>
              <h2>{m.title}</h2>
              <p>
                {m.records} records · {m.held_out} held out
              </p>
              {Object.entries(m.scores).map(([name, value]) => (
                <div className="score" key={name}>
                  {name}
                  <b>{(value * 100).toFixed(1)}%</b>
                  <div>
                    <div style={{ width: value * 100 + '%' }} />
                  </div>
                </div>
              ))}
              <details>
                <summary>Features ({m.features.length})</summary>
                <p>{m.features.join(', ')}</p>
              </details>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function Chart({ events }: { events: RecordData['events'] }) {
  const [kind, setKind] = useState('');
  const [query, setQuery] = useState('');
  const labels: Record<string, string> = {
    Encounter: 'Encounters',
    Condition: 'Diagnoses',
    Observation: 'Results',
    MedicationRequest: 'Medications',
    Procedure: 'Procedures',
    Claim: 'Claims',
    Immunization: 'Immunizations',
  };
  const visible = events.filter(
    (e) =>
      (!kind || kind === e.category) &&
      e.summary.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="pad">
      <div className="fields">
        <label>
          Record type
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">All records ({events.length})</option>
            {Object.entries(labels).map(([code, label]) => (
              <option key={code} value={code}>
                {label} ({events.filter((e) => e.category === code).length})
              </option>
            ))}
          </select>
        </label>
        <label>
          Search chart
          <input
            type="search"
            placeholder="Find a result or diagnosis"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <p>Medplum · FHIR R4 · {visible.length} matching entries</p>
      {!visible.length && <Empty>No matching chart entries.</Empty>}
      {visible.map((e) => (
        <div className="event" key={e.id}>
          <CalendarDays />
          <div>
            {e.summary.length > 200 ? (
              <details>
                <summary>{e.summary.split(' · ')[0].slice(0, 140)}…</summary>
                {e.summary}
              </details>
            ) : (
              e.summary
            )}
            <small>
              {labels[e.category!] || e.category} ·{' '}
              {e.recorded.replace('T', ' ') || 'Date unavailable'}
            </small>
          </div>
        </div>
      ))}
    </div>
  );
}
