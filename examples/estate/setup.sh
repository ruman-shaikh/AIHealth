#!/usr/bin/env bash
# Install and start the systems listed in README.md. Safe to run again: it skips
# finished downloads and leaves running services alone.
set -euo pipefail

ESTATE="${ESTATE:-$HOME/estate}"
export PGHOST="${PGHOST:-127.0.0.1}" PGPORT="${PGPORT:-5433}" PGUSER="${PGUSER:-postgres}"
REDIS_PORT="${REDIS_PORT:-6379}"
MEDPLUM_PORT="${MEDPLUM_PORT:-8103}"
HAPI_PORT="${HAPI_PORT:-8104}"
ODOO_PORT="${ODOO_PORT:-8105}"
HAPI_COMMIT=19097cac6db6e34ccec5410c4a2c1cfbb8afa5dd
SYNTHEA_SHA=8ba04f7d73abadd5a377e41edf24c5c83935a1cb07c6d982cd5db731ef1cf445

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
mkdir -p "$ESTATE"/{medplum,hapi,synthea,odoo,logs}
unset JAVA_TOOL_OPTIONS # The JVM prints it, which clutters the logs.
export LC_ALL=C.UTF-8 # Synthea drops patients with accented names in other locales.

sql() { psql -v ON_ERROR_STOP=1 -d postgres -tAqc "$1"; }
up() { curl -fsS -m 10 -o /dev/null "$1" 2>/dev/null; }

# serve NAME URL DIRECTORY COMMAND... starts a service unless its URL already answers.
serve() {
  local name=$1 url=$2 dir=$3 log="$ESTATE/logs/$1.log"
  shift 3
  if ! up "$url"; then
    (cd "$dir" && exec setsid nohup "$@" >"$log" 2>&1 </dev/null) &
    for _ in $(seq 90); do up "$url" && break; sleep 2; done
    up "$url" || { echo "$name did not start. See $log" >&2; exit 1; }
  fi
  echo "$name  $url"
}

sql 'select 1' >/dev/null || { echo "Start PostgreSQL on $PGHOST:$PGPORT first." >&2; exit 1; }
# One role and database per system. Odoo refuses to run as a superuser.
for name in medplum hapi odoo; do
  [ -n "$(sql "SELECT 1 FROM pg_roles WHERE rolname='$name'")" ] ||
    sql "CREATE ROLE $name LOGIN PASSWORD '$name'"
  [ -n "$(sql "SELECT 1 FROM pg_database WHERE datname='$name'")" ] ||
    sql "CREATE DATABASE $name OWNER $name"
done
redis-cli -p "$REDIS_PORT" -a medplum --no-auth-warning ping >/dev/null 2>&1 ||
  redis-server --bind 127.0.0.1 --port "$REDIS_PORT" --requirepass medplum \
    --dir "$ESTATE/logs" --daemonize yes >/dev/null

# Medplum. dpkg reports an error when Node was not installed from apt, but still unpacks.
if [ ! -d /usr/lib/medplum/packages/server ]; then
  curl -fL --retry 3 -o "$ESTATE/medplum/medplum.deb" \
    https://apt.medplum.com/debian/pool/stable/m/me/medplum_5.3.1_amd64.deb
  dpkg -i "$ESTATE/medplum/medplum.deb" >"$ESTATE/logs/medplum-dpkg.log" 2>&1 || true
fi
config=/etc/medplum/medplum.config.json
[ -f $config ] || cp $config.dpkg-new $config
python3 - $config "$PGHOST" "$PGPORT" "$REDIS_PORT" "$MEDPLUM_PORT" <<'PY'
import json, sys
path, host, port, redis, http = sys.argv[1:]
config = json.load(open(path))
config["database"].update(host=host, port=int(port), username="medplum", password="medplum")
config["redis"].update(host="127.0.0.1", port=int(redis), password="medplum")
config.update(port=int(http), baseUrl=f"http://localhost:{http}/")
json.dump(config, open(path, "w"), indent=2)
PY
mkdir -p /var/lib/medplum/binary
serve medplum "http://127.0.0.1:$MEDPLUM_PORT/healthcheck" /usr/lib/medplum \
  node packages/server/dist/index.js "file:$config"
[ -s "$ESTATE/medplum-credentials.json" ] ||
  python3 "$here/bootstrap-medplum.py" "http://127.0.0.1:$MEDPLUM_PORT" "$ESTATE/medplum-credentials.json"

# HAPI FHIR
starter="$ESTATE/hapi/starter"
if [ ! -s "$starter/target/ROOT.war" ]; then
  git init -q "$starter"
  git -C "$starter" fetch -q --depth 1 https://github.com/hapifhir/hapi-fhir-jpaserver-starter $HAPI_COMMIT
  git -C "$starter" checkout -q FETCH_HEAD
  (cd "$starter" && mvn -q -B package -DskipTests -Pboot) >"$ESTATE/logs/hapi-build.log" 2>&1
fi
serve hapi "http://127.0.0.1:$HAPI_PORT/fhir/metadata" "$starter" \
  java -Xmx2g -jar target/ROOT.war --server.address=127.0.0.1 --server.port="$HAPI_PORT" \
  --spring.datasource.url="jdbc:postgresql://$PGHOST:$PGPORT/hapi" \
  --spring.datasource.username=hapi --spring.datasource.password=hapi \
  --spring.datasource.driver-class-name=org.postgresql.Driver \
  --spring.jpa.properties.hibernate.dialect=ca.uhn.fhir.jpa.model.dialect.HapiFhirPostgres94Dialect

# Odoo, from the nightly source since it is not on PyPI
odoo="$ESTATE/odoo/venv/bin/odoo"
if [ ! -x "$odoo" ]; then
  mkdir -p "$ESTATE/odoo/src"
  curl -fL --retry 3 https://nightly.odoo.com/18.0/nightly/src/odoo_18.0.latest.tar.gz |
    tar xz --strip-components=1 -C "$ESTATE/odoo/src"
  python3 -m venv "$ESTATE/odoo/venv"
  # The psycopg2 wheel avoids a compiler, and python-ldap is only for LDAP sign-in.
  sed -E '/^python-ldap/Id; s/^psycopg2\b/psycopg2-binary/I' "$ESTATE/odoo/src/requirements.txt" \
    >"$ESTATE/odoo/requirements.txt"
  {
    "$ESTATE/odoo/venv/bin/pip" install -r "$ESTATE/odoo/requirements.txt"
    "$ESTATE/odoo/venv/bin/pip" install --no-deps -e "$ESTATE/odoo/src"
  } >"$ESTATE/logs/odoo-install.log" 2>&1
fi
odoo_args=(-d odoo --db_host="$PGHOST" --db_port="$PGPORT" --db_user=odoo --db_password=odoo --log-level=warn)
[ -n "$(psql -d odoo -tAc "SELECT to_regclass('ir_module_module')")" ] ||
  "$odoo" "${odoo_args[@]}" -i base,account --without-demo=all --stop-after-init \
    >"$ESTATE/logs/odoo-init.log" 2>&1
serve odoo "http://127.0.0.1:$ODOO_PORT/web/login" "$ESTATE" \
  "$odoo" "${odoo_args[@]}" --http-interface=127.0.0.1 --http-port="$ODOO_PORT"

# Synthea
jar="$ESTATE/synthea/synthea.jar"
[ -s "$jar" ] || curl -fL --retry 3 -o "$jar" \
  https://github.com/synthetichealth/synthea/releases/download/v3.3.0/synthea-with-dependencies.jar
echo "$SYNTHEA_SHA  $jar" | sha256sum -c --quiet -
[ -d "$ESTATE/synthea/cohort/fhir" ] ||
  java -Xmx3g -jar "$jar" -s 4217 -cs 902 -p 12 -r 20221231 -e 20221231 -o false \
    --generate.thread_pool_size=1 --exporter.years_of_history=5 \
    --exporter.fhir.export=true --exporter.fhir.transaction_bundle=true \
    --exporter.baseDirectory="$ESTATE/synthea/cohort" \
    Massachusetts Boston >"$ESTATE/logs/synthea.log" 2>&1
echo "synthea  $ESTATE/synthea/cohort/fhir"
