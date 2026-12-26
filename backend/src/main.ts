import { Pool } from 'pg';
import { createApp } from './app';
const env = process.env;
const demo = env.DEMO_MODE === 'true';
if (!demo && (!env.DOCTOR_PASSWORD || (!env.MEDPLUM_URL && !env.PATIENT_PASSWORD)))
  throw Error('Configure the enabled accounts’ passwords or explicitly enable DEMO_MODE.');
const db = new Pool();
// Without a listener, a dropped idle connection ends the process.
db.on('error', (err) => console.error('Database connection lost', err.message));
createApp(db, {
  demo,
  medplum: env.MEDPLUM_URL
    ? {
        url: env.MEDPLUM_URL.replace(/\/$/, ''),
        clientId: env.MEDPLUM_CLIENT_ID || '',
        secret: env.MEDPLUM_CLIENT_SECRET || '',
      }
    : undefined,
  secure: env.SECURE_COOKIE === 'true',
  doctorPassword: env.DOCTOR_PASSWORD,
  patientPassword: env.PATIENT_PASSWORD,
  mlUrl: env.ML_URL || 'http://127.0.0.1:5050',
}).listen(Number(env.PORT || 4000), env.MEDPLUM_URL ? '127.0.0.1' : '0.0.0.0');
