# Vendor estate

Several unrelated systems running side by side, for work on data that is split and duplicated between vendors. All of them are upstream open-source releases.

| System | Role | Address |
| --- | --- | --- |
| Medplum 5.3.1 | FHIR record store used by the [hospital example](../hospital) | 127.0.0.1:8103 |
| HAPI FHIR JPA 9.0.0 | Second, independent FHIR store | 127.0.0.1:8104 |
| Odoo 18 | Billing and accounting | 127.0.0.1:8105 |
| Synthea 3.3.0 | Generates the synthetic patients | Files only |

Each server has its own PostgreSQL role and database. Medplum also needs Redis.

## Run it

Use a disposable Debian or Ubuntu machine with Node, Java 21, Maven, Python 3, Redis and a running PostgreSQL 16. The script connects as the `postgres` superuser on port 5433 unless `PGUSER` and `PGPORT` say otherwise. Run it as root, since it installs the Medplum package. It downloads about 1 GB.

```bash
examples/estate/setup.sh
```

Then load 12 patients into Medplum and run the hospital test.

```bash
estate="${ESTATE:-$HOME/estate}"
eval "$(python3 -c "
import json, sys
for key, value in json.load(open(sys.argv[1])).items():
    if key.startswith('MEDPLUM_'): print(f'export {key}={value}')" "$estate/medplum-credentials.json")"
python3 examples/hospital/load.py "$estate/synthea/cohort/fhir" --limit 12
cd backend && npm ci && HOSPITAL_TEST=true npm test
```

The tests also need the clinic database described in the [development guide](../../docs/development.md).

## Limits

- Only Medplum holds patients. HAPI FHIR and Odoo start empty, and nothing links the systems yet.
- There is no lab system. [OpenELIS Global](https://github.com/I-TECH-UW/OpenELIS-Global-2) is the likely choice and installs through Docker Compose.
- Passwords are fixed defaults. Medplum has no setting for its listen address, so it accepts connections on every interface. Keep the machine behind a firewall.
