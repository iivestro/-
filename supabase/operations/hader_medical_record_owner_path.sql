-- Applied to both HADER staging and production on 2026-12-01.
-- Existing records were validated before application; this is a recorded operation.
ALTER TABLE public.patient_medical_records
ADD CONSTRAINT hader_medical_record_owner_path
CHECK (split_part(file_path, '/', 1) = patient_id::text AND strpos(file_path, '/') > 0);
