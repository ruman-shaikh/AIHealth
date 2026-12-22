import { useState, ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from 'react-query';
import { Dialog, Alert } from '@mui/material';
import { Check, ChevronRight, X, Search, Plus, CalendarPlus, ArrowRight } from 'lucide-react';
import {
  clinicalData,
  open,
  close,
  useModal,
  Task,
  Visit,
  Person,
  format,
  api,
  refresh,
  errorText,
  shift,
} from './api';

export function Logo() {
  return (
    <div className="brand">
      <svg width="37" height="37" viewBox="0 0 40 40" fill="none" aria-hidden>
        <rect x="1" y="1" width="38" height="38" rx="12" fill="#24cfbb" />
        <path
          d="M7 21h7l4-11 5 20 4-9h6"
          stroke="#082c3a"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      AIHealth
    </div>
  );
}
export function Avatar({ name }: { name: string }) {
  return (
    <span className={'avatar c' + (name.charCodeAt(0) % 5)}>
      {name
        .replace('Dr. ', '')
        .split(' ')
        .map((v) => v[0])
        .join('')}
    </span>
  );
}
export function Patient({ p }: { p: Person }) {
  return (
    <Link className="patient" to={'/patients/' + p.id}>
      <Avatar name={p.name} />
      <span>
        {p.name}
        <small>
          {p.deceased ? 'Deceased · ' : ''}
          {p.id.slice(0, 12)}
        </small>
      </span>
    </Link>
  );
}
export function Badge({ value }: { value: string }) {
  return <span className={'badge ' + value.split(' ')[0]}>{value}</span>;
}
export function Title({
  text,
  sub,
  children,
}: {
  text: string;
  sub: string;
  children?: ReactNode;
}) {
  return (
    <div className="title">
      <div>
        <h1>{text}</h1>
        <p>{sub}</p>
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}
export function AddTask({ id }: { id?: string }) {
  return (
    <button className="primary" onClick={() => open('task', id)}>
      <Plus />
      New task
    </button>
  );
}
export function AddVisit({ id, date }: { id?: string; date?: string }) {
  return (
    <button className="outline" onClick={() => open('visit', id, date)}>
      <CalendarPlus />
      Book visit
    </button>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
export function Tasks({ tasks }: { tasks: Task[] }) {
  const { person, today } = clinicalData();
  const update = useMutation(
    (task: Task) => api.patch('/tasks/' + task.id, { done: !task.completed }),
    { onSettled: () => refresh() },
  );
  return (
    <>
      {update.isError && <Alert severity="error">{errorText(update.error)}</Alert>}
      {tasks.length === 0 && <Empty>No tasks here.</Empty>}
      {tasks.map((t) => (
        <div className={'task ' + (t.completed ? 'done' : '')} key={t.id}>
          <button
            className="check"
            aria-label={(t.completed ? 'Reopen ' : 'Complete ') + t.title}
            disabled={update.isLoading}
            onClick={() => update.mutate(t)}
          >
            {t.completed && <Check />}
          </button>
          <div className="grow">
            <strong>{t.title}</strong>
            <small>
              <Link to={'/patients/' + t.patient}>{person(t.patient).name}</Link> ·{' '}
              <span className={t.due < today && !t.completed ? 'late' : ''}>
                {t.completed
                  ? 'Completed'
                  : t.due === today
                    ? 'Today'
                    : t.due === shift(today, 1)
                      ? 'Tomorrow'
                      : format(t.due)}
              </span>
            </small>
          </div>
          <Badge value={t.priority} />
        </div>
      ))}
    </>
  );
}
export function Visits({ visits }: { visits: Visit[] }) {
  const { person, today, doctor } = clinicalData();
  const update = useMutation(
    ({ id, status }: { id: Visit['id']; status: string }) => api.patch('/visits/' + id, { status }),
    { onSettled: () => refresh() },
  );
  const [visit, setVisit] = useState<Visit>();
  if (!visits.length) return <Empty>No appointments for this date.</Empty>;
  return (
    <>
      {update.isError && <Alert severity="error">{errorText(update.error)}</Alert>}
      <div className="tableScroll">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              {doctor && <th>Patient</th>}
              <th>Visit type</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {visits.map((v) => (
              <tr key={v.id}>
                <td>{v.time}</td>
                {doctor && (
                  <td>
                    <Patient p={person(v.patient)} />
                  </td>
                )}
                <td>{v.reason}</td>
                <td>
                  <Badge value={v.status} />
                </td>
                <td>
                  <button
                    className="icon"
                    aria-label={'Visit details at ' + v.time}
                    onClick={() => setVisit(v)}
                  >
                    <ChevronRight />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {visit && (
        <Popup title="Visit details" dismiss={() => setVisit(undefined)}>
          <Patient p={person(visit.patient)} />
          <p>
            {visit.reason} · {visit.date} at {visit.time} UTC
          </p>
          <Badge value={visit.status} />
          {doctor && ['Scheduled', 'Checked in'].includes(visit.status) && (
            <div className="actions bottom">
              {[
                'Cancelled',
                ...(visit.date <= today
                  ? [visit.status === 'Scheduled' ? 'Checked in' : 'Completed']
                  : []),
              ].map((status) => (
                <button
                  key={status}
                  disabled={update.isLoading}
                  className={status === 'Cancelled' ? 'outline' : 'primary'}
                  onClick={() => {
                    update.mutate({ id: visit.id, status });
                    setVisit(undefined);
                  }}
                >
                  {status === 'Cancelled'
                    ? 'Cancel visit'
                    : status === 'Checked in'
                      ? 'Check in'
                      : 'Complete visit'}
                </button>
              ))}
            </div>
          )}
        </Popup>
      )}
    </>
  );
}
export function Popup({
  title,
  dismiss = close,
  children,
}: {
  title: string;
  dismiss?: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onClose={dismiss} fullWidth maxWidth="xs" aria-labelledby="popup-title">
      <div className="popup">
        <header>
          <h2 id="popup-title">{title}</h2>
          <button onClick={dismiss} aria-label="Close dialog" className="icon">
            <X />
          </button>
        </header>
        {children}
      </div>
    </Dialog>
  );
}
function SearchPatients() {
  const { patients } = clinicalData();
  const [query, setQuery] = useState('');
  const nav = useNavigate();
  const matches = patients.filter((p) =>
    (p.name + ' ' + p.id).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <Popup title="Find a patient">
      <label className="search">
        <Search />
        <input
          autoFocus
          placeholder="Search by name or ID"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && matches[0]) {
              nav('/patients/' + matches[0].id);
              close();
            }
          }}
        />
      </label>
      <div className="results">
        {matches.map((p) => (
          <div key={p.id} onClick={close}>
            <Patient p={p} />
          </div>
        ))}
        {!matches.length && <Empty>No matches</Empty>}
      </div>
    </Popup>
  );
}
export function Modals({ logout }: { logout: () => void }) {
  const modal = useModal();
  const { patients, user, tasks, today, doctor, hospital } = clinicalData();
  const task = modal?.type === 'task';
  const create = useMutation(
    (body: Record<string, FormDataEntryValue>) => api.post(task ? '/tasks' : '/visits', body),
    {
      onSuccess: async () => {
        await refresh();
        close();
      },
    },
  );
  if (!modal) return null;
  if (modal.type === 'search') return <SearchPatients />;
  if (modal.type === 'profile')
    return (
      <Popup title="My account">
        <div className="patient">
          <Avatar name={user.name} />
          {user.name}
        </div>
        <p>
          {doctor ? 'Primary care physician' : 'Patient'} ·{' '}
          {hospital ? 'Medplum hospital' : 'Northside Clinic'}
        </p>
        <p>All records are synthetic. Appointment times use UTC.</p>
        <button className="outline" onClick={logout}>
          Sign out
        </button>
      </Popup>
    );
  if (modal.type === 'alerts')
    return (
      <Popup title="Due and overdue">
        <Tasks tasks={tasks.filter((t) => !t.completed && t.due <= today)} />
        <Link className="more" to="/tasks" onClick={close}>
          Open worklist <ArrowRight />
        </Link>
      </Popup>
    );
  if (!doctor || modal.type === 'menu') return null;
  return (
    <Popup title={task ? 'New task' : 'Book visit'} dismiss={create.isLoading ? () => {} : close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(Object.fromEntries(new FormData(e.currentTarget)));
        }}
      >
        <label>
          Patient
          <select name="patient" required defaultValue={modal.patient || ''}>
            <option disabled value="">
              Select patient
            </option>
            {patients
              .filter((p) => !p.deceased)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.id}
                </option>
              ))}
          </select>
        </label>
        <label>
          {task ? 'Task' : 'Visit type'}
          <input
            name={task ? 'title' : 'reason'}
            placeholder={task ? 'Review lab report' : 'Follow-up'}
            required
            pattern=".*\S.*"
            maxLength={task ? 120 : 60}
          />
        </label>
        <div className="fields">
          <label>
            {task ? 'Due date' : 'Date'}
            <input
              type="date"
              name={task ? 'due' : 'date'}
              min={today}
              defaultValue={modal.date && modal.date > today ? modal.date : today}
              required
            />
          </label>
          {task ? (
            <label>
              Priority
              <select name="priority" defaultValue="Normal">
                <option>Low</option>
                <option>Normal</option>
                <option>High</option>
              </select>
            </label>
          ) : (
            <label>
              Time (UTC)
              <input name="time" type="time" required />
            </label>
          )}
        </div>
        {create.isError && <Alert severity="error">{errorText(create.error)}</Alert>}
        <div className="actions bottom">
          <button className="outline" onClick={close} disabled={create.isLoading} type="button">
            Cancel
          </button>
          <button disabled={create.isLoading} className="primary">
            {task ? 'Create task' : 'Book visit'}
          </button>
        </div>
      </form>
    </Popup>
  );
}
