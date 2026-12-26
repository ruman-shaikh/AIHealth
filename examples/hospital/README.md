# Hospital example

AIHealth uses a separately running [Medplum](https://github.com/medplum/medplum) server. It needs neither a fork nor a source checkout. A clinician can browse and filter longitudinal charts, create follow-up tasks, and schedule and complete appointments. This example assumes a single test clinician with access to a dedicated synthetic project.

```text
Synthea R4 bundles  →  load.py  →  Medplum  ←  Express  ←  React
                                   │             │
                              FHIR records    AIHealth sessions
                              PostgreSQL      separate PostgreSQL database
                              Redis or Valkey

Public benchmarks   →  calibrate.py  →  aggregate JSON  →  bed simulation
```

## Run the hospital workspace

1. Start an isolated, loopback-only Medplum instance using the [upstream Docker guide](https://www.medplum.com/docs/self-hosting/running-full-medplum-stack-in-docker) or [Ubuntu package](https://www.medplum.com/docs/self-hosting/install-on-ubuntu). The integration trial used the [5.3.1 server package](https://apt.medplum.com/debian/pool/stable/m/me/medplum_5.3.1_amd64.deb), Node 24, PostgreSQL 16 and Valkey 8.1.1. Keep its database separate from AIHealth.
2. Create an empty synthetic project and a [client application](https://www.medplum.com/docs/auth/client-credentials). Grant the importer transaction, search and create rights for the eight resource types below. The running API needs read and search plus create and update on Task and Appointment. Use separate clients for import and runtime where possible. Keep credentials in the backend shell only.
3. From the AIHealth root, use a local Python 3 environment and a Java runtime supported by [Synthea](https://github.com/synthetichealth/synthea/releases/tag/v3.3.0). Set the server root, without the FHIR suffix. Adjust the port to match the installation. The commands below use Bash.

```bash
export MEDPLUM_URL=http://127.0.0.1:8103
read -rp 'Project client ID > ' MEDPLUM_CLIENT_ID
read -rsp 'Project client secret > ' MEDPLUM_CLIENT_SECRET
export MEDPLUM_CLIENT_ID MEDPLUM_CLIENT_SECRET

work=$(mktemp -d)
curl -fL https://github.com/synthetichealth/synthea/releases/download/v3.3.0/synthea-with-dependencies.jar -o "$work/synthea.jar"
echo "8ba04f7d73abadd5a377e41edf24c5c83935a1cb07c6d982cd5db731ef1cf445  $work/synthea.jar" | sha256sum -c -
java -Xmx1800m -jar "$work/synthea.jar" -s 4217 -cs 902 -p 80 -r 20221231 -e 20221231 -o false \
  --generate.thread_pool_size=1 --exporter.years_of_history=5 \
  --exporter.fhir.export=true --exporter.fhir.transaction_bundle=true \
  --exporter.csv.export=true --exporter.baseDirectory="$work/cohort" Massachusetts Boston
python3 examples/hospital/load.py "$work/cohort/fhir" --limit 32
```

4. Use an empty local AIHealth database. Set PGHOST, PGPORT, PGUSER, PGPASSWORD and PGDATABASE in the API shell. The clinic seed is unnecessary. Set the runtime client credentials in place of the importer credentials before starting Express.

```bash
psql -v ON_ERROR_STOP=1 -f database/schema.sql
cd backend
npm ci
npm run build
DEMO_MODE=true npm start
```

5. In a separate terminal, run `cd frontend && npm ci && npm run dev` from the repository root. Open the local Vite URL and choose **Clinician → Patients → Chart**. Filter by results or medications. Create a task and close it from Worklist. Check its status in the Medplum project. The optional Models page requires the [Python service](../../docs/development.md). Hospital charts have no prediction endpoint.

The Express process binds to loopback in hospital mode. With MEDPLUM_URL unset the app uses the local clinic implementation. Containerized clinic settings are separate. Demo mode has no password protection. Use disposable synthetic records only. The client covers a single project and the hospital tag filters example records. A tag alone provides no access control.

## What crosses the API

- The [adapter](../../backend/src/medplum.ts) requests a client credentials token at `/oauth2/token`. The browser sees only its AIHealth session cookie.
- The directory queries tagged Patient resources. The chart searches Encounter, Condition, MedicationRequest, Observation, Procedure, Claim and Immunization by patient under `/fhir/R4`. It verifies references again before returning summaries. Dates for chart events come from the source. Scheduling uses today's UTC calendar.
- New work becomes a FHIR Task referring to the patient. Closing and reopening change its status. An Appointment moves from booked to checked-in to fulfilled, or to cancelled before fulfillment. A visit holds a 30 minute slot. The adapter searches that interval and rejects an overlapping appointment, then a conditional create reserves the exact start time. The search runs before the write, so a simultaneous booking can still pass where the clinic database, which enforces the interval as a constraint, would refuse it. Updates use the resource version in If-Match.
- Run `HOSPITAL_TEST=true npm test` in backend with both a disposable AIHealth test database seeded with the clinic example for the clinic tests and a disposable Medplum project for the hospital test. The integration test leaves synthetic workflow records.

## Imported cohort

The reference run generated 80 patients, 2,968 encounters and 28,694 observations. The five-year export can retain older clinical history. The bounded import keeps the last 32 exported entries of each supported type per patient plus encounters referenced by those entries. It projects selected fields and resolves referenced medication codes. Claim summaries omit line items. Notes, staff, organizations and imaging are outside the projection.

| Resource | Count verified by FHIR search |
| --- | ---: |
| Patient | 80 |
| Encounter | 1,893 |
| Condition | 1,529 |
| MedicationRequest | 823 |
| Observation | 2,496 |
| Procedure | 2,060 |
| Immunization | 621 |
| Claim | 1,991 |
| **Total** | **11,493** |

Each patient is a separate transaction. A serial rerun skips existing patient identifiers. Run one loader at a time. Use a fresh project to try another limit. `--count 1` limits the run to one new patient. `--limit 0` selects all entries of the supported types and can exceed server bundle limits. Only the bounded setting was integration-tested.

## Explore hospital flow

```sh
node --test examples/hospital/flow.test.js
python3 examples/hospital/export.py > hospital-flow.html
```

Open the resulting HTML locally. Adjust daily arrivals, ward beds and ICU beds. Move the clock to inspect the hourly census. The simulation is independent of the EHR and never creates encounters in patient charts.

The reference run with 90 arrivals per day, 60 ward beds and six ICU beds produced 2,768 arrivals, 309 admission decisions and a peak of 11 patients boarding. Increasing arrivals by 30% with fixed capacity produced a peak of 70. This is one seeded stress test. It starts with 14 days of warmup, samples Poisson arrivals, and fits lognormal stays from median and quartile estimates. ED decision times use an assumed three-hour median. Admission decisions and arrivals are counted separately within the window. The wait metric runs from decision to bed placement, including eventual placements after the window. Total hospital stay is an imperfect ward proxy. Transfers, staffing and scheduled admissions are missing.

## Public data and reproducibility

The checked-in [benchmarks](benchmarks.json) contain aggregate statistics. [Source URLs](sources.json) pin the public files used for computation. To reproduce them, use the Synthea CSV export and a Python environment with pandas. Keep all input files outside the repository. The download option retrieves the public files only. Some CMS snapshot URLs may expire.

```bash
python3 -m pip install pandas
python3 examples/hospital/calibrate.py "$work/public" "$work/cohort/csv" --download > "$work/benchmarks.json"
diff -u examples/hospital/benchmarks.json "$work/benchmarks.json"
```

| Source | Application and limits |
| --- | --- |
| [MIMIC-IV demo 2.2](https://physionet.org/content/mimic-iv-demo/2.2/) | 100 patients and 275 admissions. Median stay 4.853 days. Median nonnegative lab chart-to-storage delay 65 minutes. This interval does not measure collection-to-verification time. |
| [MIMIC-IV FHIR demo 2.1.0](https://physionet.org/content/mimic-iv-fhir-demo/2.1.0/) | Checked eight files for resource types and subject links. The 107,727 lab observations correspond in count to the relational lab events. Prescription and MedicationRequest counts differ. Do not count the FHIR conversion as another population. |
| [eICU demo 2.0.1](https://physionet.org/content/eicu-crd-demo/2.0.1/) | 2,520 unit stays across 186 facilities. Median ICU duration 35.333 hours. Critical care has a distinct case mix. |
| [CDC NHAMCS 2022](https://www.cdc.gov/nchs/data/nhamcs/web_tables/2022-nhamcs-ed-web-tables.pdf) | Table 23 supplies routing probabilities. Of all ED visits, 11.5% were admitted, including 2% to critical care. These constants are transcribed in flow.js. |
| [CMS DE-SynPUF](https://www.cms.gov/data-research/statistics-trends-and-reports/medicare-claims-synthetic-public-use-files) | 2008–2010 inpatient sample 1 contains 66,773 segments and 66,705 distinct claim IDs. Synthetic billing check only. Synthea supplies each chart's own claims. |
| [CMS data](https://data.cms.gov/) | CCN 220086 at Beth Israel Deaconess provides a facility benchmark. Hospital directory, 2022 cost reports, 2022 Medicare provider and DRG files, 2025 ED OP-18b and FY 2026 readmission ratios have different periods and denominators. Reported beds are not an available bed count. |

PhysioNet demo statistics are derived from the linked MIMIC-IV, MIMIC-IV on FHIR and eICU Collaborative Research Database demo releases under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See each release for author credits, citation and license terms. The full [MIMIC-IV](https://physionet.org/content/mimiciv/3.1/) and [eICU](https://physionet.org/content/eicu-crd/) datasets require credentialed access and agreements. No patient-level source data is distributed.

The lab comparison uses numeric measurements in mg/dL, including repeated measurements, without case-mix adjustment. Median glucose was 81.9 in Synthea, 121 in MIMIC and 122 in eICU. Median creatinine was 1.6, 1.0 and 1.0 respectively. Synthea covers community as well as hospital encounters. These differences motivate further stratified calibration. The simulation fits stay distributions only and leaves the chart values intact.
