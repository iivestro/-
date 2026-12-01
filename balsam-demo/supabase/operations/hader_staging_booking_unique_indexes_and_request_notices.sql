-- Applied only to PATIENT-STAGING; preserve the existing v2 capacity and actor guards.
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
CREATE OR REPLACE FUNCTION private.hader_notify_booking_created()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $body$
DECLARE recipient uuid;
BEGIN
 IF NEW.status IS DISTINCT FROM 'pending' THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='appointments' THEN
   SELECT profile_id INTO recipient FROM public.doctors WHERE id=NEW.doctor_id;
 ELSE
   SELECT profile_id INTO recipient FROM public.center_doctors WHERE id=NEW.center_doctor_id;
   INSERT INTO public.notifications(user_id,title,message)
   SELECT profile_id,'طلب حجز جديد','افتح حجوزات المركز لمراجعة الطلب.'
   FROM public.medical_centers WHERE id=NEW.center_id AND profile_id IS NOT NULL AND profile_id IS DISTINCT FROM recipient;
 END IF;
 IF recipient IS NOT NULL THEN
   INSERT INTO public.notifications(user_id,title,message) VALUES(recipient,'طلب حجز جديد','افتح قائمة الحجوزات لمراجعة الطلب.');
 END IF;
 RETURN NEW;
END $body$;
REVOKE ALL ON FUNCTION private.hader_notify_booking_created() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER hader_doctor_request_notice AFTER INSERT ON public.appointments FOR EACH ROW EXECUTE FUNCTION private.hader_notify_booking_created();
CREATE TRIGGER hader_center_request_notice AFTER INSERT ON public.center_appointments FOR EACH ROW EXECUTE FUNCTION private.hader_notify_booking_created();
