# Choosing a hospital environment for AIHealth

**Bahmni Standard is the first choice for rehearsing end-to-end hospital operations. Medplum is the first integration for AIHealth's execution layer.** Only Medplum has been run against AIHealth. Bahmni remains a separate integration candidate.

## How the shortlist changed

The review used qualitative comparisons. GitHub stars, language and hospital counts carried no numerical weights. A named deployment helps establish field use. It cannot establish that a particular version supports a required write.

| Decision | Evidence and consequence |
| --- | --- |
| Start with six candidates | Check for a clinical data model, evidence of field use and a way to integrate external applications. All six merit investigation. |
| Narrow the hospital shortlist | OpenEMR's strongest fit here is ambulatory care and claims. Keep it as a billing reference. For OpenMRS, evaluate its clinical model through Bahmni, which already packages downstream hospital services. Four candidates remain. |
| Narrow the first integration | VistA offers deep inpatient workflows, but operating M and translating FileMan files and site conventions adds a specialized integration project. GNU Health brings hospital modules, but its Tryton model requires additional mapping and validation of the write path. Retain both as references. |
| Compare Bahmni and Medplum | A lab order moving through an independent lab system gives Bahmni an advantage for operational fidelity. A FHIR task written by the application and read back by the clinician gives Medplum a shorter path to an executable test. The first build prioritizes the latter. |
| Verify the chosen path | Load synthetic charts, query linked resources, create and complete a task, book and complete an appointment, check rejected transitions and repeat the import. Medplum passed this bounded trial. There was no equivalent runtime trial of the other five. |

## Code and deployment evidence

| Candidate | Internal representation and integration cost | Field evidence and its limits |
| --- | --- | --- |
| [OpenEMR](https://github.com/openemr/openemr/blob/master/sql/database.sql) | PHP and MySQL/MariaDB. Demographics, encounter forms, lists and billing tables. FHIR APIs exist. The reviewed schema gives us less of the inpatient lab and ward workflow preassembled than Bahmni. | [Community success stories](https://www.open-emr.org/wiki/index.php/OpenEMR_Success_Stories) include Pohnpei Community Health Center. Self-reported use. |
| [OpenMRS](https://github.com/openmrs/openmrs-core/blob/master/api/src/main/java/org/openmrs/Encounter.java) | Java, relational visits, encounters, orders and concept-coded observations. The [FHIR2 module](https://github.com/openmrs/openmrs-module-fhir2) explains why an Encounter can map to a visit or an encounter. Test mappings in the actual distribution. | [KenyaEMR](https://openmrs.org/kenyaemr-o3-success-story/) documents a deployed distribution. Individual modules and workflows vary by site. |
| [VistA](https://github.com/WorldVistA/VistA) | M globals and FileMan dictionaries, packages accessed through interfaces including RPCs. Strong precedent for orders, results, pharmacy and CPRS. A realistic install needs package and dictionary expertise. | [VA enterprise VistA assessment](https://department.va.gov/privacy/wp-content/uploads/sites/5/2024/04/FY24EnterpriseVeteransHealthInformationSystemsandTechnologyArchitectureEnterpriseVistAPIA.pdf) documents VA operations. WorldVistA fork equivalence remains unverified. |
| [GNU Health](https://codeberg.org/gnuhealth/his) | Python, Tryton and PostgreSQL. Hospitalization, lab and clinical models fit the domain. The exact FHIR Task and Appointment round trip remains unverified. | [GNU Health](https://www.gnuhealth.org/) lists Bafia Hospital in Cameroon and Mahosot Hospital in Laos. The list does not establish current module coverage. |
| [Bahmni Standard](https://github.com/Bahmni/bahmni-docker/blob/master/bahmni-standard/docker-compose.yml) | OpenMRS for clinical records, OpenELIS for lab work and Odoo for business workflows, with separate stores and synchronization. Excellent for testing real cross-system delays and conflicting states. More services to configure and reconcile. | [Bahmni implementations](https://www.bahmni.org/implementations) describe CURE International's hospital network. Later inpatient rollout targets require separate verification. |
| [Medplum](https://github.com/medplum/medplum) | TypeScript, PostgreSQL and Redis-compatible infrastructure. FHIR R4 resources, references, versions and searches fit Synthea and the Express boundary. Ward boards, dispensing and human work queues still require implementation. | [MediMind case study](https://www.medplum.com/blog/medimind-case-study) describes a contract covering 25 hospitals in Georgia. A contract does not establish all 25 went live. |

## What the trial establishes

The [hospital example](../examples/hospital) uses Medplum as the record store in hospital mode. AIHealth's own PostgreSQL database handles sessions. Clinical reads and writes go through the Medplum R4 API. The saved cohort contains 80 synthetic patients and 11,493 resources before workflow tests. A second import skipped all 80 patients. Medplum rejected an incomplete medication mapping during setup, so the loader resolves both codeable concepts and medication references.

The trial covers chart review and clinician-initiated actions. It leaves ward transfers, order dispatch, specimen tracking, pharmacy verification, administration records, clinician assignment, autonomous rules and escalation unverified. The bed simulation runs independently.

## What would change the choice

Run the same admission-to-discharge scenario in Bahmni Standard. Admit a patient, place a lab order, collect a specimen, post and correct a result, create a review task, transfer the patient, then discharge. Delay a result until after discharge and deliver the notification twice. Require one traceable open review task with the correct owner, patient and encounter. Check the action in the receiving clinician's normal work queue. If the objective is an immediately usable inpatient environment, start with Bahmni for this test. Keep a single authoritative source per record and avoid mirroring writes blindly between stores.

[Oracle Health's open sandbox](https://docs.oracle.com/en/industries/health/millennium-platform-apis/mfrap/srv_root_url.html) is read-only. Its public [capability statement](https://fhir-open.cerner.com/r4/ec2458f2-1e24-41c8-b71b-0e701af7583d/metadata) was inspected. [Epic's developer documentation](https://fhir.epic.com/Documentation?docId=fhir) describes sandbox testing and authorization. Neither vendor has been write-tested. Before enabling an adapter, verify the tenant's allowed interactions, SMART scopes, supported status transitions, audit behavior and destination queue. A local FHIR write alone proves none of those.

## A second store, in part

The [vendor estate](../examples/estate) is a partial answer to the test above. It
runs Medplum and a HAPI FHIR JPA server as independent stores on separate
databases, with Odoo as the business layer, all from upstream distributions
rather than from a fork or a mock. Every component was taken past starting: each
answered the call it exists to answer, and Medplum additionally accepted a
project, a verified `client_credentials` grant and a 12-patient import.

It does not settle the Bahmni question. Two FHIR servers diverge on search
parameters, extensions, identifiers and terminology validation, which is real but
narrower than two unrelated data models. More importantly the estate has no lab
system: OpenELIS Global installs through Docker Compose, and a native build was
not attempted. Without it there is no specimen, no result to delay past discharge
and no duplicate notification, so the admission-to-discharge scenario above
remains unrun. Nothing has been written to the second server and no record has
been reconciled across the two.
