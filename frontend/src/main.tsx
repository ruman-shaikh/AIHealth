import { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { QueryClientProvider, useMutation } from 'react-query';
import {
  BrowserRouter,
  Routes,
  Route,
  NavLink,
  Navigate,
  useNavigate,
  useLocation,
} from 'react-router-dom';
import { Alert, CircularProgress } from '@mui/material';
import {
  LayoutDashboard,
  Users,
  CalendarDays,
  ClipboardList,
  ChartNoAxesCombined,
  Search,
  Bell,
  LogOut,
  Building2,
  ChevronDown,
  Menu,
  Stethoscope,
  UserRound,
  ArrowRight,
  FlaskConical,
  X,
} from 'lucide-react';
import {
  api,
  client,
  store,
  useSession,
  useWorkspace,
  Session,
  Account,
  open,
  close,
  useModal,
  errorText,
} from './api';
import { Modals, Logo, Avatar } from './common';
import { Overview, Patients, Worklist, Schedule } from './Clinic';
import { RecordView, Models } from './Record';
import '@fontsource-variable/inter/index.css';
import './style.css';

// A session cookie is shared by tabs. Drop cached records in other windows on account changes.
const authChannel =
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('aihealth-session');
if (authChannel) authChannel.onmessage = () => window.location.replace('/');
function Login({ demo, hospital }: { demo: boolean; hospital?: boolean }) {
  const [actor, setActor] = useState('doctor');
  const signIn = useMutation(
    (password: string) => api.post<Session>('/login', { actor, password }),
    {
      onSuccess: (r) => {
        authChannel?.postMessage('login');
        client.removeQueries('workspace');
        client.removeQueries('record');
        client.setQueryData('session', r.data);
      },
    },
  );
  return (
    <div className="login">
      <aside>
        <Logo />
        <div>
          <span className="kicker">{hospital ? 'MEDPLUM · FHIR R4' : 'NORTHSIDE CLINIC'}</span>
          <h1>
            One place to <br />
            follow care.
          </h1>
          <p>Review patient records, trace changes over time and coordinate follow-ups.</p>
        </div>
        <svg viewBox="0 0 700 290" preserveAspectRatio="none" aria-hidden="true">
          {Array.from({ length: 33 }, (_, n) => (
            <path
              key={n}
              d={`M -20 ${135 + n * 3} C 110 ${155 + n * 3}, 170 ${10 + n * 7}, 300 ${130 + 3 * n} S 490 ${175 - 6 * n}, 720 ${40 + n * 6}`}
              stroke="#50dfca"
              strokeWidth="1.4"
              opacity={0.2 + n * 0.013}
              fill="none"
            />
          ))}
        </svg>
      </aside>
      <main>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            signIn.mutate(String(new FormData(e.currentTarget).get('password') || ''));
          }}
        >
          <h1>{demo ? 'Explore AIHealth' : 'Welcome back'}</h1>
          <p>
            {demo
              ? 'Choose a demo workspace. All records are synthetic.'
              : 'Choose your role and enter your password.'}
          </p>
          {(['doctor', 'patient'] as const)
            .filter((r) => !hospital || r === 'doctor')
            .map((role) => (
              <button
                type="button"
                aria-pressed={actor === role || (role === 'patient' && actor === 'other')}
                className={
                  'choice ' +
                  (actor === role || (role === 'patient' && actor === 'other') ? 'chosen' : '')
                }
                key={role}
                onClick={() => setActor(role)}
              >
                {role === 'doctor' ? <Stethoscope /> : <UserRound />}
                <span>
                  {role === 'doctor' ? 'Clinician' : 'Patient'}
                  <small>{role === 'doctor' ? 'Dr. Sarah Chen' : 'Olivia Bennett'}</small>
                </span>
                <i />
              </button>
            ))}
          {demo && actor !== 'doctor' && (
            <label>
              Sample record
              <select value={actor} onChange={(e) => setActor(e.target.value)}>
                <option value="patient">Olivia Bennett · complete</option>
                <option value="other">Maya Torres · missing labs</option>
              </select>
            </label>
          )}
          {!demo && (
            <label>
              Password
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
          )}
          {signIn.isError && <Alert severity="error">{errorText(signIn.error)}</Alert>}
          <button className="primary" disabled={signIn.isLoading}>
            {demo ? 'Open workspace' : 'Sign in'}
            <ArrowRight />
          </button>
          <small>
            <FlaskConical /> Educational use only. No real patient data.
          </small>
        </form>
      </main>
    </div>
  );
}
function Workspace({ user }: { user: Account }) {
  const nav = useNavigate(),
    loc = useLocation(),
    modal = useModal();
  const { data, error, refetch } = useWorkspace();
  const doctor = user.role === 'doctor';
  const logout = useMutation(() => api.post('/logout', {}), {
    onSuccess: async () => {
      authChannel?.postMessage('logout');
      close();
      nav('/');
      await client.cancelQueries();
      client.clear();
      window.location.replace('/');
    },
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (doctor && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open('search');
      }
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [doctor]);
  useEffect(() => {
    close();
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  if (error || !data)
    return (
      <div className="center">
        {error ? (
          <button className="outline" onClick={() => refetch()}>
            Retry workspace
          </button>
        ) : (
          <CircularProgress />
        )}
      </div>
    );
  const slots = data.tasks.filter((t) => !t.completed);
  const links = [
    { to: '/', label: doctor ? 'Overview' : 'My record', icon: LayoutDashboard },
    ...(doctor ? [{ to: '/patients', label: 'Patients', icon: Users }] : []),
    { to: '/schedule', label: 'Schedule', icon: CalendarDays },
    ...(doctor ? [{ to: '/tasks', label: 'Worklist', icon: ClipboardList }] : []),
    { to: '/models', label: 'Models', icon: ChartNoAxesCombined },
  ];
  return (
    <div className={'shell ' + (modal?.type === 'menu' ? 'expanded' : '')}>
      <div className="shade" onClick={close} />
      <aside className="sidebar">
        <Logo />
        <button aria-label="Close sidebar" className="icon mobile" onClick={close}>
          <X />
        </button>
        <span className="kicker">WORKSPACE</span>
        <nav>
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink end={to === '/'} key={to} to={to} onClick={close}>
              <Icon />
              {label}
              {to === '/tasks' && <b>{slots.length}</b>}
            </NavLink>
          ))}
        </nav>
        <footer>
          <div className="clinic">
            <Building2 />
            <div>
              {data.hospital ? 'Hospital' : 'Northside Clinic'}
              <small>{data.hospital ? 'Medplum · FHIR R4' : 'Primary care'}</small>
            </div>
          </div>
          <button onClick={() => logout.mutate()}>
            <LogOut />
            Sign out
          </button>
        </footer>
      </aside>
      <div className="workspace">
        <div className="topbar">
          <button aria-label="Menu" className="icon mobile" onClick={() => open('menu')}>
            <Menu />
          </button>
          {doctor ? (
            <button className="search" onClick={() => open('search')}>
              <Search />
              <span>Search patients...</span>
              <kbd>Ctrl K</kbd>
            </button>
          ) : (
            <b>Patient portal</b>
          )}
          <div className="grow" />
          <span className="demo">
            <FlaskConical />
            Synthetic data
          </span>
          {doctor && (
            <button className="icon bell" aria-label="Due tasks" onClick={() => open('alerts')}>
              <Bell />
              {slots.some((t) => t.due <= data.today) && <i />}
            </button>
          )}
          <button className="identity" onClick={() => open('profile')}>
            <Avatar name={user.name} />
            <div>
              {user.name}
              <small>{doctor ? 'Physician' : 'Patient'}</small>
            </div>
            <ChevronDown />
          </button>
        </div>
        <main className="content">
          {logout.isError && <Alert severity="error">Could not sign out. Please retry.</Alert>}
          <Routes>
            <Route path="/" element={doctor ? <Overview /> : <RecordView />} />
            {doctor && (
              <>
                <Route path="/patients" element={<Patients />} />
                <Route path="/patients/:id" element={<RecordView key={loc.pathname} />} />
                <Route path="/tasks" element={<Worklist />} />
              </>
            )}
            <Route path="/schedule" element={<Schedule />} />
            <Route path="/models" element={<Models />} />
            <Route path="*" element={<Navigate replace to="/" />} />
          </Routes>
        </main>
        <Modals key={modal?.type} logout={() => logout.mutate()} />
      </div>
    </div>
  );
}
function App() {
  const { data, error } = useSession();
  if (error || !data)
    return (
      <div className="center">
        {error ? (
          <button className="outline" onClick={() => location.reload()}>
            Reconnect to AIHealth
          </button>
        ) : (
          <CircularProgress />
        )}
      </div>
    );
  return data.user ? (
    <Workspace user={data.user} />
  ) : (
    <Login demo={data.demo} hospital={data.hospital} />
  );
}
api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401 && err.config?.url !== '/login') location.replace('/');
    return Promise.reject(err);
  },
);
createRoot(document.getElementById('root')!).render(
  <Provider store={store}>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </Provider>,
);
