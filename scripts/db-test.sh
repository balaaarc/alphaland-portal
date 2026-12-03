#!/usr/bin/env bash
# Builds a throwaway database from the migrations and runs the SQL tests.
# Usage: PGURL=postgres://postgres:postgres@localhost:5432/postgres scripts/db-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."
PGURL=${PGURL:-postgres://postgres:postgres@localhost:5432/postgres}
DB=alphaland_test
psql "$PGURL" -qX -v ON_ERROR_STOP=1 -c "drop database if exists $DB" -c "create database $DB"
TEST_URL="${PGURL%/*}/$DB"
run() { psql "$TEST_URL" -qX -v ON_ERROR_STOP=1 -f "$1" > /dev/null; }
run supabase/tests/00_supabase_stub.sql
for f in supabase/migrations/*.sql; do run "$f"; done
run supabase/seed.sql
for f in supabase/tests/[1-9]*.sql; do
  echo "== $f"
  psql "$TEST_URL" -qX -v ON_ERROR_STOP=1 -f "$f"
done
echo "All database tests passed"
