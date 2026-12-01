-- Applied to staging and production on 2026-12-01.
-- Keep each environment's existing implementation and function privileges.
DO $hader$
DECLARE item record; definition text; revised text;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('public.doctor_decide_appointment(uuid,text,timestamp with time zone,text)'::regprocedure, 'decision'),
    ('public.center_decide_appointment(uuid,text,timestamp with time zone,text)'::regprocedure, 'decision'),
    ('public.home_service_accept(uuid,double precision,double precision)'::regprocedure, 'patient'),
    ('public.home_service_accept_saved(uuid)'::regprocedure, 'patient')
  ) AS v(fn, category)
  LOOP
    definition := pg_get_functiondef(item.fn);
    IF item.category = 'decision' THEN
      revised := replace(definition, 'if p_action not in (''confirm'',''reschedule'') then', 'if p_action is null or p_action not in (''confirm'',''reschedule'') then');
      IF revised = definition THEN RAISE EXCEPTION 'Unexpected decision function definition: %', item.fn; END IF;
    ELSE
      revised := regexp_replace(definition, E'\\mbegin\\M', 'begin
  if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.role=''patient'' and p.approval_status=''approved'') then
    raise exception using errcode=''42501'', message=''Approved patient account required'';
  end if;', 'i');
      IF revised = definition THEN RAISE EXCEPTION 'Unexpected home service function definition: %', item.fn; END IF;
    END IF;
    EXECUTE revised;
  END LOOP;
END
$hader$;
