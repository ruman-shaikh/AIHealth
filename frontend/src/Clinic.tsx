import { useState, lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import {
  AreaChart,
  Area,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CalendarDays,
  ClipboardList,
  Users,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Search,
} from 'lucide-react';
import { clinicalData, format, shift, Workspace } from './api';
import { AddTask, AddVisit, Tasks, Visits, Title } from './common';

export function volume(w: Workspace, period: number) {
  const counts = new Map<string, number>();
  for (const v of w.visits)
    if (v.status === 'Completed') counts.set(v.date, (counts.get(v.date) || 0) + 1);
  return Array.from({ length: period }, (_, i) => {
    const date = shift(w.today, i - period);
    return { date, Visits: counts.get(date) || 0, Previous: counts.get(shift(date, -period)) || 0 };
  });
}
function Chart() {
  const w = clinicalData();
  const [period, setPeriod] = useState(7);
  const data = volume(w, period);
  return (
    <section className="card chart">
      <header>
        <h2>Visit volume</h2>
        <select
          aria-label="Visit volume range"
          value={period}
          onChange={(e) => setPeriod(+e.target.value)}
        >
          <option value={7}>Last 7 days</option>
          <option value={14}>Last 14 days</option>
        </select>
      </header>
      <div className="legend">
        <i />
        Completed visits
        <i />
        Previous period
      </div>
      <div className="plot">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ left: -29, top: 10, right: 16, bottom: 5 }}>
            <defs>
              <linearGradient id="volume" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#16ac9f" stopOpacity={0.28} />
                <stop offset="100%" stopColor="#16ac9f" stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="4 5" stroke="#e8edf1" />
            <XAxis
              dataKey="date"
              tickFormatter={(d) =>
                format(d, { weekday: 'short', ...(period === 14 ? { day: 'numeric' } : {}) })
              }
              tickMargin={9}
              axisLine={false}
              tickLine={false}
              minTickGap={12}
            />
            <YAxis tickMargin={7} allowDecimals={false} axisLine={false} tickLine={false} />
            <Tooltip labelFormatter={(v) => format(v)} contentStyle={{ borderRadius: 12 }} />
            <Area
              isAnimationActive={false}
              dataKey="Previous"
              type="monotone"
              fill="none"
              stroke="#aab9d1"
              strokeDasharray="5 5"
              strokeWidth={2}
            />
            <Area
              isAnimationActive={false}
              dataKey="Visits"
              type="monotone"
              fill="url(#volume)"
              stroke="#06988c"
              strokeWidth={3}
              dot={{ r: 3, fill: 'white', strokeWidth: 2 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
export function Overview() {
  const { today, tasks, patients, visits, hospital } = clinicalData();
  const active = tasks.filter((t) => !t.completed);
  const todayVisits = visits.filter((v) => v.date === today && v.status !== 'Cancelled');
  const done = todayVisits.filter((v) => v.status === 'Completed').length;
  const cards = [
    {
      label: 'Patients',
      value: patients.length,
      hint: hospital ? 'Synthetic FHIR records' : 'Assigned to you',
      icon: Users,
      path: '/patients',
    },
    {
      label: "Today's visits",
      value: todayVisits.length,
      hint: todayVisits.filter((v) => v.status === 'Checked in').length + ' checked in',
      icon: CalendarDays,
      path: '/schedule',
    },
    {
      label: 'Completed visits',
      value: done,
      hint: todayVisits.length - done + ' remaining today',
      icon: CalendarCheck2,
      path: '/schedule',
    },
    {
      label: 'Open tasks',
      value: active.length,
      hint: active.filter((t) => t.due < today).length + ' overdue',
      icon: ClipboardList,
      path: '/tasks',
    },
  ];
  return (
    <>
      <Title
        text={hospital ? 'Hospital overview' : 'Clinic overview'}
        sub={format(today, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
      >
        <AddVisit />
        <AddTask />
      </Title>
      <div className="stats">
        {cards.map(({ label, value, hint, icon: Icon, path }) => (
          <Link className="card stat" key={label} to={path}>
            <div>
              <span>{label}</span>
              <b>{value}</b>
              <small>{hint}</small>
            </div>
            <div className="tile">
              <Icon />
            </div>
          </Link>
        ))}
      </div>
      <div className="overview">
        <Chart />
        <section className="card">
          <header>
            <h2>
              My tasks <em>{active.length}</em>
            </h2>
            <Link className="more" to="/tasks">
              View all <ArrowRight />
            </Link>
          </header>
          <Tasks tasks={active.slice(0, 4)} />
        </section>
      </div>
      <section className="card">
        <header>
          <h2>Today’s schedule</h2>
          <Link className="more" to="/schedule">
            Full schedule <ArrowRight />
          </Link>
        </header>
        <Visits visits={todayVisits.slice(0, 5)} />
      </section>
    </>
  );
}

export function Schedule() {
  const { today, visits, doctor } = clinicalData();
  const [date, setDate] = useState(today);
  const slots = visits.filter((v) => v.date === date);
  return (
    <>
      <Title text="Schedule" sub="Appointment times are shown in UTC.">
        {doctor && <AddVisit date={date} />}
      </Title>
      <section className="card">
        <header>
          <h2>{format(date, { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
          <div className="actions">
            <button className="outline" onClick={() => setDate(today)}>
              Today
            </button>
            <button
              aria-label="Previous day"
              className="icon"
              onClick={() => setDate(shift(date, -1))}
            >
              <ChevronLeft />
            </button>
            <input
              aria-label="Schedule date"
              type="date"
              value={date}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
            />
            <button aria-label="Next day" className="icon" onClick={() => setDate(shift(date, 1))}>
              <ChevronRight />
            </button>
          </div>
        </header>
        <Visits visits={slots} />
      </section>
    </>
  );
}

export function Worklist() {
  const { tasks, today } = clinicalData();
  const [tab, setTab] = useState('Open');
  const filters = ['Open', 'Overdue', 'Completed'];
  return (
    <>
      <Title text="Worklist" sub="Follow up on care tasks for your patients.">
        <AddTask />
      </Title>
      <section className="card">
        <div className="tabs">
          {filters.map((t) => (
            <button key={t} onClick={() => setTab(t)} className={tab === t ? 'selected' : ''}>
              {t}
            </button>
          ))}
        </div>
        <Tasks
          tasks={tasks.filter((t) =>
            tab === 'Completed' ? t.completed : !t.completed && (tab === 'Open' || t.due < today),
          )}
        />
      </section>
    </>
  );
}

const Grid = lazy(() => import('./Directory'));
export function Patients() {
  const [search, setSearch] = useState('');
  return (
    <>
      <Title text="Patients" sub="Select a patient to open their record.">
        <AddVisit />
      </Title>
      <section className="card">
        <header>
          <label className="search">
            <Search />
            <input
              aria-label="Filter directory"
              placeholder="Filter by name or ID"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </header>
        <Suspense fallback={<p>Loading directory…</p>}>
          <Grid search={search} />
        </Suspense>
      </section>
    </>
  );
}
