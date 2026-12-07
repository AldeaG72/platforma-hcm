#!/usr/bin/env bash
# Creates the local development / test databases and the two database roles.
#   hcm_owner – owns the schema, runs migrations and the seed (bypasses RLS as owner)
#   hcm_app   – used by the running application; Row Level Security always applies
# Run once, as a PostgreSQL superuser:  sudo -u postgres bash scripts/db-setup.sh
# Passwords below are for LOCAL DEVELOPMENT ONLY.
set -euo pipefail

psql -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hcm_owner') THEN
    CREATE ROLE hcm_owner LOGIN PASSWORD 'hcm_owner_dev';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hcm_app') THEN
    CREATE ROLE hcm_app LOGIN PASSWORD 'hcm_app_dev' NOBYPASSRLS;
  END IF;
END $$;
SQL

for db in hcm_dev hcm_test hcm_e2e; do
  if ! psql -tAc "SELECT 1 FROM pg_database WHERE datname = '$db'" | grep -q 1; then
    psql -v ON_ERROR_STOP=1 -c "CREATE DATABASE $db OWNER hcm_owner"
  fi
  psql -v ON_ERROR_STOP=1 -d "$db" -c "GRANT CONNECT ON DATABASE $db TO hcm_app; GRANT USAGE ON SCHEMA public TO hcm_app;"
done
echo "OK: databases hcm_dev, hcm_test and hcm_e2e are ready."
