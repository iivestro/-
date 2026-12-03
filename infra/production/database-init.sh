#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB"   -v hader_password="$HADER_DB_PASSWORD" <<'SQL'
CREATE ROLE hader_app LOGIN PASSWORD :'hader_password';
ALTER DATABASE hader OWNER TO hader_app;
-- PostgreSQL 16 public schema is owned by pg_database_owner.
REVOKE ALL ON DATABASE hader FROM PUBLIC;
SQL
