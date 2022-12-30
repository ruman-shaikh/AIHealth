import { Pool } from 'pg';
import { createApp } from './app';
const env = process.env;
const demo = env.DEMO_MODE === 'true';
if (!demo && (!env.DOCTOR_PASSWORD || !env.PATIENT_PASSWORD))
  throw Error('Configure both passwords or explicitly enable DEMO_MODE.');
const db = new Pool();
createApp(db, {
  demo,
  secure: env.SECURE_COOKIE === 'true',
  doctorPassword: env.DOCTOR_PASSWORD,
  patientPassword: env.PATIENT_PASSWORD,
  mlUrl: env.ML_URL || 'http://127.0.0.1:5050',
}).listen(Number(env.PORT || 4000));
