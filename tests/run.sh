#!/bin/sh
# ใช้: PGDATABASE=dtrack_test sh tests/run.sh   (ฐานข้อมูลเปล่า)
set -e; cd "$(dirname "$0")"
for f in 00_stub_supabase.sql ../database/01_schema.sql ../database/02_functions.sql ../database/03_hospitals.sql; do psql -q -v ON_ERROR_STOP=1 -f "$f"; done
psql -q -t -f security_test.sql 2>&1 | grep -vE '^\s*$'
