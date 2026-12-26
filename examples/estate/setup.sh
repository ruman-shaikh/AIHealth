#!/usr/bin/env bash
# Stand up the vendor estate described in README.md from upstream distributions.
# Idempotent: re-running skips downloads and restarts only what is not answering.
set -euo pipefail

ESTATE="${ESTATE:-$HOME/estate}"
PGPORT="${PGPORT:-5433}"
PGHOST="${PGHOST:-127.0.0.1}"
REDIS_PORT="${REDIS_PORT:-6379}"
REDIS_PASSWORD="${REDIS_PASSWORD:-medplum}"
MEDPLUM_PORT="${MEDPLUM_PORT:-8103}"
HAPI_PORT="${HAPI_PORT:-8104}"
ODOO_PORT="${ODOO_PORT:-8105}"
SYNTHEA_SHA=8ba04f7d73abadd5a377e41edf24c5c83935a1cb07c6d982cd5db731ef1cf445

here=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
mkdir -p "$ESTATE"/{medplum,hapi,synthea,odoo,logs}
export PGHOST PGPORT
export PGUSER="${PGUSER:-postgres}"

say() { printf '\n== %s\n' "$1"; }
up() { curl -fsS -m 10 -o /dev/null "$1" 2>/dev/null; }

# The JVM here reads JAVA_TOOL_OPTIONS for proxy settings, which Maven and the
# Synthea jar both print to stdout and which breaks checksum and log parsing.
unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS || true

say "PostgreSQL and Redis"
psql -tAc 'select 1' >/dev/null 2>&1 || {
  echo "No PostgreSQL on $PGHOST:$PGPORT. Start one before running this." >&2
  exit 1
}
for db in medplum hapi; do
  psql -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1 \
    || psql -d postgres -q -c "CREATE DATABASE $db;"
done
# Odoo refuses to run as a PostgreSQL superuser, so it gets a role of its own.
psql -d postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname='odoo'" | grep -q 1 \
  || psql -d postgres -q -c "CREATE ROLE odoo LOGIN PASSWORD 'odoo' CREATEDB;"
psql -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='odoo'" | grep -q 1 \
  || psql -d postgres -q -c "CREATE DATABASE odoo OWNER odoo;"
redis-cli -p "$REDIS_PORT" -a "$REDIS_PASSWORD" --no-auth-warning ping >/dev/null 2>&1 \
  || redis-server --port "$REDIS_PORT" --daemonize yes \
       --requirepass "$REDIS_PASSWORD" --dir "$ESTATE/logs"

say "Medplum"
if [ ! -d /usr/lib/medplum/packages/server ]; then
  deb="$ESTATE/medplum/medplum_5.3.1_amd64.deb"
  [ -s "$deb" ] || curl -fL --retry 3 -o "$deb" \
    https://apt.medplum.com/debian/pool/stable/m/me/medplum_5.3.1_amd64.deb
  # Exit 1 is expected where Node was not installed from apt: the payload is
  # unpacked and runnable, only the postinst dependency check fails.
  dpkg -i "$deb" >"$ESTATE/logs/medplum-dpkg.log" 2>&1 || true
  [ -d /usr/lib/medplum/packages/server ] || { echo "Medplum payload missing" >&2; exit 1; }
fi
[ -f /etc/medplum/medplum.config.json ] \
  || cp /etc/medplum/medplum.config.json.dpkg-new /etc/medplum/medplum.config.json
python3 - "$PGHOST" "$PGPORT" "$MEDPLUM_PORT" <<'PY'
import json, sys
host, port, http = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
path = "/etc/medplum/medplum.config.json"
config = json.load(open(path))
config["database"].update(host=host, port=port)
config["port"] = http
config["baseUrl"] = f"http://localhost:{http}/"
json.dump(config, open(path, "w"), indent=2)
PY
mkdir -p /var/lib/medplum/binary
if ! up "http://127.0.0.1:$MEDPLUM_PORT/healthcheck"; then
  ( cd /usr/lib/medplum && nohup node packages/server/dist/index.js \
      "file:/etc/medplum/medplum.config.json" >"$ESTATE/logs/medplum.log" 2>&1 & )
  for _ in $(seq 60); do up "http://127.0.0.1:$MEDPLUM_PORT/healthcheck" && break; sleep 3; done
fi
up "http://127.0.0.1:$MEDPLUM_PORT/healthcheck" \
  || { echo "Medplum did not come up; see $ESTATE/logs/medplum.log" >&2; exit 1; }
[ -s "$ESTATE/medplum-credentials.json" ] \
  || MEDPLUM_URL="http://127.0.0.1:$MEDPLUM_PORT" \
     MEDPLUM_CREDENTIALS="$ESTATE/medplum-credentials.json" \
     python3 "$here/examples/estate/bootstrap-medplum.py"

say "HAPI FHIR"
war="$ESTATE/hapi/starter/target/ROOT.war"
if [ ! -s "$war" ]; then
  [ -d "$ESTATE/hapi/starter" ] || git clone --depth 1 \
    https://github.com/hapifhir/hapi-fhir-jpaserver-starter "$ESTATE/hapi/starter"
  ( cd "$ESTATE/hapi/starter" && mvn -q -B package -DskipTests -Pboot ) \
    >"$ESTATE/logs/hapi-build.log" 2>&1
fi
if ! up "http://127.0.0.1:$HAPI_PORT/fhir/metadata"; then
  ( cd "$ESTATE/hapi/starter" && nohup java -Xmx2g -jar target/ROOT.war \
      --server.port="$HAPI_PORT" \
      --spring.datasource.url="jdbc:postgresql://$PGHOST:$PGPORT/hapi" \
      --spring.datasource.username=postgres \
      --spring.datasource.password=postgres \
      --spring.datasource.driver-class-name=org.postgresql.Driver \
      --spring.jpa.properties.hibernate.dialect=ca.uhn.fhir.jpa.model.dialect.HapiFhirPostgres94Dialect \
      >"$ESTATE/logs/hapi.log" 2>&1 & )
  for _ in $(seq 60); do up "http://127.0.0.1:$HAPI_PORT/fhir/metadata" && break; sleep 3; done
fi
up "http://127.0.0.1:$HAPI_PORT/fhir/metadata" \
  || { echo "HAPI did not come up; see $ESTATE/logs/hapi.log" >&2; exit 1; }

say "Odoo"
src=$(ls -d "$ESTATE"/odoo/odoo-18.0* 2>/dev/null | grep -v '\.tar\.gz$' | head -1 || true)
if [ -z "$src" ]; then
  tar_file="$ESTATE/odoo/odoo-18.0.tar.gz"
  [ -s "$tar_file" ] || curl -fL --retry 3 -o "$tar_file" \
    https://nightly.odoo.com/18.0/nightly/src/odoo_18.0.latest.tar.gz
  tar xzf "$tar_file" -C "$ESTATE/odoo"
  src=$(ls -d "$ESTATE"/odoo/odoo-18.0* | grep -v '\.tar\.gz$' | head -1)
fi
if [ ! -x "$ESTATE/odoo/venv/bin/odoo" ]; then
  python3 -m venv "$ESTATE/odoo/venv"
  "$ESTATE/odoo/venv/bin/pip" install --quiet --upgrade pip
  # psycopg2 wants pg_config and python-ldap wants LDAP and SASL headers. The
  # binary wheel avoids the first; python-ldap serves only the LDAP
  # authentication module, which this estate does not use.
  grep -viE '^python-ldap' "$src/requirements.txt" \
    | sed 's/^psycopg2\b/psycopg2-binary/I' > "$ESTATE/odoo/requirements.txt"
  PATH="/usr/lib/postgresql/16/bin:$PATH" \
    "$ESTATE/odoo/venv/bin/pip" install --quiet -r "$ESTATE/odoo/requirements.txt"
  "$ESTATE/odoo/venv/bin/pip" install --quiet --no-deps -e "$src"
fi
odoo_args=(--db_host="$PGHOST" --db_port="$PGPORT" --db_user=odoo --db_password=odoo)
psql -d odoo -tAc "SELECT 1 FROM information_schema.tables WHERE table_name='ir_module_module'" \
  | grep -q 1 || "$ESTATE/odoo/venv/bin/odoo" -d odoo -i base,account "${odoo_args[@]}" \
      --without-demo=all --stop-after-init --log-level=warn \
      >"$ESTATE/logs/odoo-init.log" 2>&1
if ! up "http://127.0.0.1:$ODOO_PORT/web/login"; then
  ( nohup "$ESTATE/odoo/venv/bin/odoo" -d odoo "${odoo_args[@]}" \
      --http-port="$ODOO_PORT" --log-level=warn >"$ESTATE/logs/odoo.log" 2>&1 & )
  for _ in $(seq 40); do up "http://127.0.0.1:$ODOO_PORT/web/login" && break; sleep 3; done
fi
up "http://127.0.0.1:$ODOO_PORT/web/login" \
  || { echo "Odoo did not come up; see $ESTATE/logs/odoo.log" >&2; exit 1; }

say "Synthea"
jar="$ESTATE/synthea/synthea.jar"
if [ ! -s "$jar" ]; then
  curl -fL --retry 3 -o "$jar" \
    https://github.com/synthetichealth/synthea/releases/download/v3.3.0/synthea-with-dependencies.jar
fi
echo "$SYNTHEA_SHA  $jar" | sha256sum -c -
if [ ! -d "$ESTATE/synthea/cohort/fhir" ]; then
  java -Xmx3g -jar "$jar" -s 4217 -cs 902 -p "${SYNTHEA_PATIENTS:-12}" \
    -r 20221231 -e 20221231 -o false \
    --generate.thread_pool_size=1 --exporter.years_of_history=5 \
    --exporter.fhir.export=true --exporter.fhir.transaction_bundle=true \
    --exporter.csv.export=true --exporter.baseDirectory="$ESTATE/synthea/cohort" \
    Massachusetts Boston >"$ESTATE/logs/synthea.log" 2>&1
fi

cat <<SUMMARY

Estate is up.

  Medplum      http://127.0.0.1:$MEDPLUM_PORT/healthcheck
  HAPI FHIR    http://127.0.0.1:$HAPI_PORT/fhir/metadata
  Odoo         http://127.0.0.1:$ODOO_PORT/web/login
  Synthea      $(ls "$ESTATE/synthea/cohort/fhir"/*.json 2>/dev/null | wc -l) bundles
  Credentials  $ESTATE/medplum-credentials.json (mode 600, not in the repository)
  Logs         $ESTATE/logs

Load a cohort and run the hospital suite as described in examples/estate/README.md.
SUMMARY
