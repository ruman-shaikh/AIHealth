# Vendor estate

The [hospital example](../hospital) runs one record store. One store has one
identifier space, one code system per fact and one clock, so nothing in it has
to be reconciled. The problem this project is aimed at only appears once the
same patient exists in several systems that were never designed to agree.

This example stands up that estate from real open-source systems. Nothing here
simulates a vendor with a script.

```text
Medplum          FHIR R4 record store, hospital mode          :8103
HAPI FHIR JPA    second FHIR vendor, independent store        :8104
Odoo 18          business and accounting layer                :8105
Synthea          synthetic population generator               jar

PostgreSQL 16    separate database per system                 :5433
Redis 7          Medplum queues                               :6379
```

Two FHIR servers is a narrower divergence than two unrelated EHRs. It is still
real divergence: the two differ on search parameter support, extension and
reference handling, identifier conventions and terminology validation. Vendors
implementing one standard incompatibly is a large part of the actual problem,
but it is a weaker case than a non-FHIR data model, and this example does not
claim otherwise.

**There is no lab system here.** [OpenELIS
Global](https://github.com/I-TECH-UW/OpenELIS-Global-2) supports Docker Compose
as its install path, which this environment has no daemon for. A native build
from source on Java 21 and PostgreSQL 16 is plausible and untried. Until it
runs, the estate has no independent specimen or result pipeline, which is the
single largest gap in it.

## Run it

`setup.sh` is idempotent and starts every service in the background. It needs
Node, Java 21, Maven, Python 3, PostgreSQL 16 and Redis on the host, and it
downloads roughly 1 GB.

```bash
examples/estate/setup.sh
```

Credentials are written to `$ESTATE/medplum-credentials.json` with mode 600,
outside the repository. `$ESTATE` defaults to `~/estate`.

Load a cohort and run the hospital suite against the result:

```bash
export ESTATE="${ESTATE:-$HOME/estate}"
eval "$(python3 -c "
import json; c = json.load(open('$ESTATE/medplum-credentials.json'))
for k in ('MEDPLUM_URL', 'MEDPLUM_CLIENT_ID', 'MEDPLUM_CLIENT_SECRET'):
    print(f'export {k}={c[k]}')")"
python3 examples/hospital/load.py "$ESTATE/synthea/cohort/fhir" --limit 12
cd backend && HOSPITAL_TEST=true npm test
```

## What the setup establishes

Each system was installed from its own upstream distribution and then asked to
do the thing it exists to do, rather than merely to start.

| System | Evidence | Limits |
| --- | --- | --- |
| Medplum 5.3.1 | Debian package from the upstream apt pool. Migrations ran to completion on first boot. `/healthcheck` returned 200. A project, a client application and a `client_credentials` grant were created over the API and the grant was exercised. 12 Synthea patients and 857 clinical resources imported through `examples/hospital/load.py`. | Single node, loopback only, no TLS. |
| HAPI FHIR JPA 7.4.5 | Built from `hapi-fhir-jpaserver-starter` with Maven against a dedicated PostgreSQL database. Hibernate created its schema. `/fhir/metadata` returned a capability statement. | Started and queried only. No resources written, no cross-server reconciliation attempted. |
| Odoo 18.0 | Official nightly source. Database initialised with `base` and `account`. The web endpoint and the JSON-RPC `common.version` call both answered. | No chart of accounts configured, no invoices, and nothing connected to the clinical side. |
| Synthea 3.3.0 | `synthea-with-dependencies.jar`, SHA-256 verified against the digest already pinned in the hospital example. 12 patients generated with five years of history. | Massachusetts module set only. |

With the estate running, the hospital test suite passes all five tests
including `local Medplum hospital graph and workflow round trip`, which is
skipped without a live project. That run is what verifies the interval overlap
rejection on the FHIR path; the clinic path is covered by a database exclusion
constraint and needs no live server.

## Notes that cost time

These are properties of the upstream projects, not of this repository.

- The Medplum package declares a dependency on the `nodejs` apt package. Where
  Node was installed another way, `dpkg` leaves the payload unpacked but
  unconfigured. The server runs regardless, from
  `/usr/lib/medplum/packages/server/dist/index.js` with the config path as its
  only argument.
- Creating a `ClientApplication` with a plain FHIR create produces a resource
  with a secret that cannot authenticate: the `client_credentials` grant answers
  `invalid_client`, because no `ProjectMembership` exists for it.
  `POST /admin/projects/{id}/client` creates both. `setup.sh` proves the grant
  before writing the credentials file.
- `/auth/newuser` requires a PKCE challenge. Without `codeChallenge`, the
  authorization code cannot be exchanged and the token endpoint answers
  `Missing verification context`.
- HAPI FHIR removed `run-server` from its command line tool in 7.x, and the
  Maven `hapi-fhir-cli-app` artifact is a 2 KB stub rather than a runnable jar.
  The JPA starter has to be built.
- Odoo is not published on PyPI. On Python 3.13, `psycopg2` needs `pg_config` on
  `PATH` and `python-ldap` needs LDAP and SASL headers; `psycopg2-binary` and
  dropping `python-ldap`, which only the LDAP authentication module uses, avoids
  both builds.
- Odoo refuses to start when its database user is a PostgreSQL superuser, so it
  needs a role of its own.

## Scope

Synthetic data only, as everywhere else in this repository. The estate exists to
hold the same patient in several stores that disagree; populating it so that they
disagree in ways worth resolving is separate work and is not here yet.
