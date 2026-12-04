-- Run only against the disposable, migrated Compose database. The default rehearsal rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'hader_stage' THEN RAISE EXCEPTION 'staging database required'; END IF;
END $$;
INSERT INTO native_account (id, username, password, is_superuser, first_name, last_name,
    email, is_staff, is_active, date_joined, role, full_name, governorate)
SELECT gen_random_uuid(), 'fixture-' || i, '!', false, '', '', '', false, true, now(),
       'patient', 'Synthetic Patient ' || i, '' FROM generate_series(1, 500000) AS i;
ANALYZE native_account;
EXPLAIN (ANALYZE, BUFFERS) SELECT id FROM native_account WHERE username='fixture-499999';
EXPLAIN (ANALYZE, BUFFERS) SELECT id FROM native_account WHERE role='patient'
    AND UPPER(full_name)=UPPER('Synthetic Patient 499999') LIMIT 21;
SELECT count(*) AS fixture_accounts FROM native_account WHERE username LIKE 'fixture-%';
\if :{?ephemeral_load_test}
  \if :ephemeral_load_test
    COMMIT;
  \else
    ROLLBACK;
  \endif
\else
  ROLLBACK;
\endif
