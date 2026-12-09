-- Legacy Supabase only. Django's PostgreSQL database is unaffected.
-- Client roles require ordinary row-level CRUD, not relation administration privileges.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
