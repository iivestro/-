-- Reviewable operation, NOT an automatically applied migration.
-- Execute on a disposable clone first. Existing staging v2 guards are separate.
-- The transaction fails rather than deleting or rewriting any booking.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE UNIQUE INDEX IF NOT EXISTS uq_hader_doctor_patient_day_active
 ON public.appointments (patient_id,doctor_id,(coalesce((appointment_at AT TIME ZONE 'Asia/Baghdad')::date,requested_date)))
 WHERE status IN ('pending','approved','confirmed');
CREATE UNIQUE INDEX IF NOT EXISTS uq_hader_center_patient_day_active
 ON public.center_appointments (patient_id,center_doctor_id,(coalesce((appointment_at AT TIME ZONE 'Asia/Baghdad')::date,requested_date)))
 WHERE status IN ('pending','approved','confirmed');
CREATE UNIQUE INDEX IF NOT EXISTS uq_hader_center_time_active
 ON public.center_appointments (center_doctor_id,appointment_at)
 WHERE appointment_at IS NOT NULL AND status IN ('pending','approved','confirmed');
CREATE UNIQUE INDEX IF NOT EXISTS uq_hader_doctor_time_active
 ON public.appointments (doctor_id,appointment_at)
 WHERE appointment_at IS NOT NULL AND status IN ('pending','approved','confirmed');

-- A database guard protects the direct Data API as well as both gateways.
-- Keep current RPC and notification triggers; don't replace their business logic.
CREATE OR REPLACE FUNCTION private.hader_booking_capacity_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $guard$
DECLARE
 actor uuid := auth.uid();
 provider uuid;
 effective_day date;
 available_count bigint;
 max_count integer;
 active_count bigint;
 valid_slot boolean;
 center_booking boolean := TG_TABLE_NAME='center_appointments';
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.patient_id IS DISTINCT FROM actor OR NOT EXISTS(
    SELECT 1 FROM public.profiles p WHERE p.id=actor AND p.role='patient' AND p.approval_status='approved'
  ) THEN RAISE EXCEPTION 'Approved patient required' USING ERRCODE='42501'; END IF;
  IF NEW.status IS DISTINCT FROM 'pending' OR NEW.appointment_at IS NOT NULL OR NEW.requested_date IS NULL
     OR NEW.rejection_reason IS NOT NULL OR length(coalesce(NEW.notes,''))>1000 THEN
   RAISE EXCEPTION 'Invalid booking fields' USING ERRCODE='23514';
  END IF;
 ELSE
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.notes IS DISTINCT FROM OLD.notes THEN
   RAISE EXCEPTION 'Immutable booking fields' USING ERRCODE='42501';
  END IF;
  IF center_booking THEN
   IF NEW.center_id IS DISTINCT FROM OLD.center_id OR NEW.center_doctor_id IS DISTINCT FROM OLD.center_doctor_id THEN
    RAISE EXCEPTION 'Immutable provider' USING ERRCODE='42501';
   END IF;
  ELSE
   IF NEW.doctor_id IS DISTINCT FROM OLD.doctor_id THEN RAISE EXCEPTION 'Immutable provider' USING ERRCODE='42501'; END IF;
  END IF;
  IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.appointment_at IS NOT DISTINCT FROM OLD.appointment_at
     AND NEW.requested_date IS NOT DISTINCT FROM OLD.requested_date THEN RETURN NEW; END IF;
  IF NEW.status='completed' AND OLD.status IN ('approved','confirmed') AND NEW.appointment_at IS NOT DISTINCT FROM OLD.appointment_at
     AND NEW.requested_date IS NOT DISTINCT FROM OLD.requested_date AND NEW.appointment_at<=pg_catalog.now() THEN
   RETURN NEW;
  END IF;
 END IF;
 IF NEW.status NOT IN ('pending','approved','confirmed','completed') THEN RETURN NEW; END IF;
 IF NEW.status='pending' AND NEW.appointment_at IS NOT NULL THEN RAISE EXCEPTION 'Pending date only' USING ERRCODE='23514'; END IF;
 IF NEW.status IN ('approved','confirmed','completed') AND NEW.appointment_at IS NULL THEN RAISE EXCEPTION 'Arrival time required' USING ERRCODE='23514'; END IF;
 IF NEW.appointment_at IS NOT NULL AND NEW.requested_date IS DISTINCT FROM (NEW.appointment_at AT TIME ZONE 'Asia/Baghdad')::date THEN
  RAISE EXCEPTION 'Arrival date mismatch' USING ERRCODE='23514';
 END IF;
 effective_day:=coalesce((NEW.appointment_at AT TIME ZONE 'Asia/Baghdad')::date,NEW.requested_date);
 IF effective_day IS NULL OR effective_day < (pg_catalog.now() AT TIME ZONE 'Asia/Baghdad')::date THEN RAISE EXCEPTION 'Invalid booking date' USING ERRCODE='23514'; END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Read committed required' USING ERRCODE='40001'; END IF;

 -- Use the same provider row lock as the existing booking RPCs before checking capacity.
 IF center_booking THEN
  provider:=NEW.center_doctor_id;
  PERFORM 1 FROM public.center_doctors d WHERE d.id=provider AND d.center_id=NEW.center_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.center_doctors d JOIN public.medical_centers c ON c.id=d.center_id JOIN public.profiles p ON p.id=d.profile_id
   WHERE d.id=provider AND c.id=NEW.center_id AND d.is_active AND c.is_active AND c.subscription_expires_at>pg_catalog.now() AND p.role='doctor' AND p.approval_status='approved') THEN
   RAISE EXCEPTION 'Provider unavailable' USING ERRCODE='23514';
  END IF;
  SELECT count(*),min(max_daily_patients) FILTER (WHERE NOT unlimited_daily),
   coalesce(bool_or(NEW.appointment_at IS NULL OR ((NEW.appointment_at AT TIME ZONE 'Asia/Baghdad')::time>=start_time AND (NEW.appointment_at AT TIME ZONE 'Asia/Baghdad')::time<end_time)),false)
   INTO available_count,max_count,valid_slot FROM public.center_doctor_schedules WHERE center_doctor_id=provider AND is_available AND day_of_week=extract(dow FROM effective_day);
  SELECT count(*) INTO active_count FROM public.center_appointments WHERE center_doctor_id=provider AND id IS DISTINCT FROM NEW.id
   AND status IN ('pending','approved','confirmed','completed') AND coalesce((appointment_at AT TIME ZONE 'Asia/Baghdad')::date,requested_date)=effective_day;
 ELSE
  provider:=NEW.doctor_id;
  PERFORM 1 FROM public.doctors d WHERE d.id=provider FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.doctors d JOIN public.profiles p ON p.id=d.profile_id
   WHERE d.id=provider AND d.is_active AND d.admin_is_active AND d.subscription_expires_at>pg_catalog.now() AND p.role='doctor' AND p.approval_status='approved') THEN
   RAISE EXCEPTION 'Provider unavailable' USING ERRCODE='23514';
  END IF;
  SELECT count(*),min(max_daily_patients) FILTER (WHERE NOT unlimited_daily),
   coalesce(bool_or(NEW.appointment_at IS NULL OR ((NEW.appointment_at AT TIME ZONE 'Asia/Baghdad')::time>=start_time AND (NEW.appointment_at AT TIME ZONE 'Asia/Baghdad')::time<end_time)),false)
   INTO available_count,max_count,valid_slot FROM public.doctor_schedules WHERE doctor_id=provider AND is_available AND day_of_week=extract(dow FROM effective_day);
  SELECT count(*) INTO active_count FROM public.appointments WHERE doctor_id=provider AND id IS DISTINCT FROM NEW.id
   AND status IN ('pending','approved','confirmed','completed') AND coalesce((appointment_at AT TIME ZONE 'Asia/Baghdad')::date,requested_date)=effective_day;
 END IF;
 IF available_count=0 OR NOT valid_slot THEN RAISE EXCEPTION 'Outside provider schedule' USING ERRCODE='23514'; END IF;
 IF max_count IS NOT NULL AND active_count>=max_count THEN RAISE EXCEPTION 'Daily capacity reached' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END
$guard$;
REVOKE ALL ON FUNCTION private.hader_booking_capacity_guard() FROM PUBLIC,anon,authenticated;

DROP TRIGGER IF EXISTS zz_hader_capacity_doctor ON public.appointments;
CREATE TRIGGER zz_hader_capacity_doctor BEFORE INSERT OR UPDATE ON public.appointments
 FOR EACH ROW EXECUTE FUNCTION private.hader_booking_capacity_guard();
DROP TRIGGER IF EXISTS zz_hader_capacity_center ON public.center_appointments;
CREATE TRIGGER zz_hader_capacity_center BEFORE INSERT OR UPDATE ON public.center_appointments
 FOR EACH ROW EXECUTE FUNCTION private.hader_booking_capacity_guard();
COMMIT;
