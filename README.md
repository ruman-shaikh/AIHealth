# AIHealth

AIHealth is a web application for exploring clinical records, appointments and follow-up work. A clinician can find a patient, review measurement trends, book a visit and track a task through completion. A patient can review their own record and schedule.

**Use synthetic data only.** This educational application supports a local Medplum sandbox. Its disease classifiers are research examples and cannot diagnose a patient or guide treatment.

## Choose a workspace

- [Hospital](examples/hospital) uses a local Medplum FHIR R4 server for charts, tasks and appointments. The example includes a Synthea importer and an interactive bed simulation. See the [EHR selection review](docs/ehr-selection.md).
- [Vendor estate](examples/estate) runs Medplum, a second FHIR server, Odoo and Synthea side by side from upstream distributions, so the same patient can exist in stores that disagree. No lab system yet.
- [Clinic](examples/clinic) uses a small PostgreSQL dataset for appointment, patient portal and model demonstrations. The base database image installs only the schema.

## Run the clinic locally

Install Docker with Compose v2. From the repository root, copy the example settings and set a private database password before starting the stack.

```sh
cp .env.example .env
# Edit POSTGRES_PASSWORD in .env before starting the services.
docker compose -f docker-compose.yml -f examples/clinic/compose.yml up --build -d
```

Open [localhost:3000](http://localhost:3000). The first build downloads three public UCI datasets and trains the models for validation. The model service fits its pipelines on startup.

The sample configuration enables password-free demo accounts and publishes only the web port on loopback. Choose **Clinician** for the clinic workspace, or **Patient** for an individual record. The incomplete patient example shows how the app responds to missing lab results. To require passwords, set `DEMO_MODE=false` and provide different values for `DOCTOR_PASSWORD` and `PATIENT_PASSWORD` before starting the stack.

Run `docker compose down` to stop the services. The database volume retains appointments, tasks and history. Seed dates are relative to the first database startup. All appointment times use UTC.

## Try a workflow

- Use **Ctrl K** or **Cmd K** to find Olivia Bennett. Select a measurement to inspect its history.
- Book a visit, check in the patient from Schedule and complete the visit. Create a task from the record and close it from Worklist. The timeline records both changes.
- In **Analysis**, compare model outputs for a condition. Open **Models** for the sample counts and balanced accuracy on held-out records.

[Follow-up walkthrough](examples/follow-up.md) · [Architecture and development](docs/development.md) · [Datasets and limitations](models/DATA.md)

## Components

| Directory | Responsibility |
| --- | --- |
| [frontend](frontend) | React and TypeScript, Material UI dialogs, Redux Toolkit, React Query, Axios, React Router, AG Grid and Recharts |
| [backend](backend) | Express API, scoped access, sessions, patient records and workflow updates |
| [database](database) | PostgreSQL schema for sessions and local clinic records |
| [models](models) | Internal Python service for kidney, heart, liver and diabetes classification |

The [Windows archive](https://github.com/ruman-shaikh/AIHealth/tree/windows-app) includes the Swing application and its matching Flask server. The [Android archive](https://github.com/ruman-shaikh/AIHealth/tree/android-app) contains the original mobile client.
