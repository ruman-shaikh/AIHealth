import axios from 'axios';
import { configureStore, createSlice, PayloadAction } from '@reduxjs/toolkit';
import { useSelector } from 'react-redux';
import { QueryClient, useQuery } from 'react-query';

export const api = axios.create({
  baseURL: '/api',
  timeout: 16000,
  headers: { 'X-AIHealth': 'web' },
});
export const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 20000, refetchOnWindowFocus: true } },
});
export type Person = {
  id: string;
  name: string;
  age: number | null;
  deceased?: boolean;
  sex: string;
  dob: string;
  phone: string;
};
export type Visit = {
  id: number | string;
  patient: string;
  date: string;
  time: string;
  reason: string;
  status: string;
};
export type Task = {
  id: number | string;
  patient: string;
  title: string;
  due: string;
  completed: string | null;
  priority: string;
};
export type Workspace = {
  hospital?: boolean;
  patients: Person[];
  visits: Visit[];
  tasks: Task[];
  today: string;
};
export type RecordData = {
  measurements: Record<string, string | number>;
  labs: { taken: string; pressure: number; glucose: number; creatinine: number }[];
  events: { category?: string; summary: string; recorded: string; id: number | string }[];
};
export type Catalog = Record<
  string,
  {
    title: string;
    held_out: number;
    features: string[];
    scores: Record<string, number>;
    records: number;
  }
>;
export type Prediction = { missing_or_invalid: string[]; predictions: Record<string, string> };
export type Account = { name: string; role: 'doctor' | 'patient'; patient: string | null };
export type Session = { hospital?: boolean; user: Account | null; demo: boolean };
export const get = async <T>(path: string): Promise<T> => (await api.get<T>(path)).data;
export function useSession() {
  return useQuery('session', () => get<Session>('/session'), { staleTime: 0 });
}
export function useWorkspace() {
  return useQuery('workspace', () => get<Workspace>('/workspace'), { refetchInterval: 60000 });
}
export function useCatalog() {
  return useQuery('models', () => get<Catalog>('/models'));
}
export function clinicalData() {
  const w = client.getQueryData<Workspace>('workspace')!;
  const user = client.getQueryData<Session>('session')!.user!;
  return {
    ...w,
    user,
    doctor: user.role === 'doctor',
    person: (id: string) => w.patients.find((p) => p.id === id)!,
  };
}
type Modal = {
  type: 'task' | 'visit' | 'search' | 'menu' | 'profile' | 'alerts';
  patient?: string;
  date?: string;
};
const ui = createSlice({
  name: 'ui',
  initialState: { modal: null as Modal | null },
  reducers: {
    open(state, a: PayloadAction<Modal>) {
      state.modal = a.payload;
    },
    close(state) {
      state.modal = null;
    },
  },
});
export const store = configureStore({ reducer: ui.reducer });
export const useModal = () => useSelector((s: ReturnType<typeof store.getState>) => s.modal);
export const open = (type: Modal['type'], patient?: string, date?: string) =>
  store.dispatch(ui.actions.open({ type, patient, date }));
export const close = () => {
  store.dispatch(ui.actions.close());
};
export const refresh = () =>
  Promise.all([client.invalidateQueries('workspace'), client.invalidateQueries('record')]);
export function shift(day: string, n: number) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}
export const format = (
  d: string,
  options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' },
) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });
export function errorText(err: unknown) {
  const status = axios.isAxiosError(err) && err.response?.status;
  if (status === 409) return 'This time is taken or the record changed. Refresh and choose again.';
  if (status === 401) return 'Sign-in failed. Check your credentials.';
  if (status === 503) return 'The model service is unavailable. Try again shortly.';
  if (status === 400) return 'Check your entries and try again.';
  return 'Could not complete the request. Check the connection and retry.';
}
