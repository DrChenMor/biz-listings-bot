#!/bin/bash
# A local test copy of the Deal desk database: real Postgres and PostgREST (what Supabase runs), built from
# supabase/migrations and filled with made-up businesses. No Docker. Only `npm run dev` uses it, through
# .env.development.local; the live site and the real Supabase are never touched.
#   npm run testdb          wipe it and build it again, then start it
#   npm run testdb stop     stop it
set -euo pipefail
export LC_ALL=en_US.UTF-8 LANG=en_US.UTF-8  # Postgres refuses to start without a valid locale
cd "$(dirname "$0")/.."
PG=/opt/homebrew/opt/postgresql@17/bin
DATA=.testdb/pg; PGPORT=54329; API=54330; PROXY=54321; DB=deal_desk_test
SECRET="deal-desk-local-test-secret-not-for-production-use"
stop() {
  for p in .testdb/postgrest.pid .testdb/proxy.pid; do [ -f "$p" ] && kill "$(cat "$p")" 2>/dev/null; rm -f "$p"; done
  [ -d "$DATA" ] && "$PG/pg_ctl" -D "$DATA" status >/dev/null 2>&1 && "$PG/pg_ctl" -D "$DATA" stop -m fast >/dev/null
  return 0
}
stop
[ "${1:-}" = "stop" ] && { echo "Test database stopped."; exit 0; }

rm -rf .testdb && mkdir -p .testdb
"$PG/initdb" -D "$DATA" -U postgres --auth=trust -E UTF8 --locale=en_US.UTF-8 >/dev/null
"$PG/pg_ctl" -D "$DATA" -o "-p $PGPORT -k /tmp -c listen_addresses=127.0.0.1 -c timezone=UTC" -l .testdb/postgres.log start >/dev/null
psql() { "$PG/psql" -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p $PGPORT -U postgres "$@"; }
psql -d postgres -c "create database $DB"
psql -d $DB -f scripts/testdb/roles.sql
for f in supabase/migrations/*.sql; do echo "  migration $(basename "$f")"; psql -d $DB -f "$f"; done
psql -d $DB -f scripts/testdb/grants.sql
psql -d $DB -f scripts/testdb/seed.sql

cat > .testdb/postgrest.conf <<CONF
db-uri = "postgres://authenticator:local-test-only@127.0.0.1:$PGPORT/$DB"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SECRET"
server-host = "127.0.0.1"
server-port = $API
CONF
nohup postgrest .testdb/postgrest.conf > .testdb/postgrest.log 2>&1 & echo $! > .testdb/postgrest.pid
nohup node scripts/testdb/proxy.mjs $PROXY $API > .testdb/proxy.log 2>&1 & echo $! > .testdb/proxy.pid

# The website's key for the test database: a service_role token signed with the test secret.
KEY=$(SECRET="$SECRET" node -e '
const c = require("node:crypto"), b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const head = b({ alg: "HS256", typ: "JWT" }), body = b({ role: "service_role", iss: "deal-desk-test", iat: 1764800000, exp: 2000000000 });
process.stdout.write(`${head}.${body}.${c.createHmac("sha256", process.env.SECRET).update(`${head}.${body}`).digest("base64url")}`);')
cat > .env.development.local <<ENV
# Written by scripts/testdb.sh. \`npm run dev\` reads this after .env.local, so on this Mac the website uses the
# local test database, a test password and a test key, and can't reach Google Drive. Delete this file to go back.
SUPABASE_URL=http://127.0.0.1:$PROXY
SUPABASE_SERVICE_KEY=$KEY
APP_PASSWORD=local-test-password
APP_SECRET=local-test-secret-for-signing-cookies-only
MAIL_SYNC_SECRET=local-test-mail-key
GOOGLE_SERVICE_ACCOUNT_JSON={}
GOOGLE_SERVICE_ACCOUNT_FILE=
GOOGLE_OAUTH_CLIENT_ID=
GOOGLE_OAUTH_CLIENT_SECRET=
ENV
# PostgREST takes a few seconds to read the tables; wait up to 15.
for _ in $(seq 15); do curl -sf -H "Authorization: Bearer $KEY" "http://127.0.0.1:$PROXY/rest/v1/tracking?select=business_id" >/dev/null && break; sleep 1; done
curl -sf -H "Authorization: Bearer $KEY" "http://127.0.0.1:$PROXY/rest/v1/tracking?select=business_id,stage" >/dev/null \
  && echo "Test database ready: 8 made-up businesses. Run npm run dev, sign in with the password in .env.development.local." \
  || { echo "The API didn't answer; see .testdb/postgrest.log"; exit 1; }
