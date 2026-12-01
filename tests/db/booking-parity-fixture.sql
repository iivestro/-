\set ON_ERROR_STOP on
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.profiles(id uuid PRIMARY KEY,role text,approval_status text);
CREATE TABLE public.doctors(id uuid PRIMARY KEY,profile_id uuid,is_active boolean,admin_is_active boolean,subscription_expires_at timestamptz);
CREATE TABLE public.medical_centers(id uuid PRIMARY KEY,is_active boolean,subscription_expires_at timestamptz);
CREATE TABLE public.center_doctors(id uuid PRIMARY KEY,center_id uuid,profile_id uuid,is_active boolean);
CREATE TABLE public.doctor_schedules(doctor_id uuid,day_of_week smallint,start_time time,end_time time,is_available boolean,unlimited_daily boolean,max_daily_patients integer);
CREATE TABLE public.center_doctor_schedules(center_doctor_id uuid,day_of_week smallint,start_time time,end_time time,is_available boolean,unlimited_daily boolean,max_daily_patients integer);
CREATE TABLE public.appointments(id uuid DEFAULT gen_random_uuid() PRIMARY KEY,patient_id uuid,doctor_id uuid,requested_date date,appointment_at timestamptz,status text,notes text,rejection_reason text,created_at timestamptz DEFAULT now());
CREATE TABLE public.center_appointments(id uuid DEFAULT gen_random_uuid() PRIMARY KEY,patient_id uuid,center_id uuid,center_doctor_id uuid,requested_date date,appointment_at timestamptz,status text,notes text,rejection_reason text,created_at timestamptz DEFAULT now());
\ir ../../supabase/operations/hader_booking_parity.sql
INSERT INTO profiles VALUES
 ('00000000-0000-0000-0000-000000000001','patient','approved'),
 ('00000000-0000-0000-0000-000000000002','patient','approved'),
 ('00000000-0000-0000-0000-000000000003','doctor','approved');
INSERT INTO doctors VALUES ('00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000003',true,true,now()+interval '7 days');
INSERT INTO medical_centers VALUES ('00000000-0000-0000-0000-000000000020',true,now()+interval '7 days');
INSERT INTO center_doctors VALUES ('00000000-0000-0000-0000-000000000030','00000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000003',true);
INSERT INTO doctor_schedules SELECT '00000000-0000-0000-0000-000000000010',extract(dow from ((now() at time zone 'Asia/Baghdad')::date+1))::smallint,'09:00','18:00',true,false,2;
INSERT INTO center_doctor_schedules SELECT '00000000-0000-0000-0000-000000000030',extract(dow from ((now() at time zone 'Asia/Baghdad')::date+1))::smallint,'09:00','18:00',true,false,1;
DO $test$
DECLARE day date := (now() at time zone 'Asia/Baghdad')::date+1;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
 INSERT INTO appointments(patient_id,doctor_id,requested_date,status) VALUES(auth.uid(),'00000000-0000-0000-0000-000000000010',day,'pending');
 BEGIN
  INSERT INTO appointments(patient_id,doctor_id,requested_date,status) VALUES(auth.uid(),'00000000-0000-0000-0000-000000000010',day,'pending');
  RAISE EXCEPTION 'duplicate unexpectedly accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  INSERT INTO appointments(patient_id,doctor_id,requested_date,status) VALUES('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000010',day,'pending');
  RAISE EXCEPTION 'forged ownership unexpectedly accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO center_appointments(patient_id,center_id,center_doctor_id,requested_date,status) VALUES(auth.uid(),'00000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000030',day,'pending');
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 BEGIN
  INSERT INTO center_appointments(patient_id,center_id,center_doctor_id,requested_date,status) VALUES(auth.uid(),'00000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000030',day,'pending');
  RAISE EXCEPTION 'center capacity unexpectedly bypassed';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  INSERT INTO appointments(patient_id,doctor_id,requested_date,status) VALUES(auth.uid(),'00000000-0000-0000-0000-000000000010',day+1,'pending');
  RAISE EXCEPTION 'outside schedule unexpectedly accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO appointments(patient_id,doctor_id,requested_date,status) VALUES(auth.uid(),'00000000-0000-0000-0000-000000000010',day,'pending');
 IF (SELECT count(*) FROM appointments)<>2 OR (SELECT count(*) FROM center_appointments)<>1 THEN RAISE EXCEPTION 'unexpected row count'; END IF;
END $test$;
SELECT 'PASS: synthetic booking ownership, duplicate, schedule and capacity checks' AS result;
