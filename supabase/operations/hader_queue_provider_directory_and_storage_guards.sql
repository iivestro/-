-- Applied to production on 2026-12-01; environment-specific function guards.
DO $hader$
DECLARE item record; definition text; revised text; c text; k text;
BEGIN
 FOR item IN SELECT p.oid::regprocedure AS fn,p.proname AS name FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('patient_appointment_queue_data','home_service_patient_queue_positions','home_service_progress','home_service_provider_requests','home_service_provider_requests_v2','home_service_publish_results','home_service_book','home_service_directory') LOOP
  definition:=pg_get_functiondef(item.fn);
  IF item.name IN ('patient_appointment_queue_data','home_service_patient_queue_positions') THEN
   revised:=replace(definition,'p.role=''patient'')','p.role=''patient'' and p.approval_status=''approved'')');
  ELSIF item.name IN ('home_service_progress','home_service_publish_results') THEN
   revised:=replace(definition,'and p.approved','and p.approved and exists(select 1 from public.profiles hp where hp.id=p.account_id and hp.approval_status in (''pending'',''approved''))');
  ELSIF item.name IN ('home_service_provider_requests','home_service_provider_requests_v2') THEN
   revised:=replace(definition,'and provider.approved','and provider.approved and exists(select 1 from public.profiles hp where hp.id=provider.account_id and hp.approval_status in (''pending'',''approved''))');
  ELSIF item.name='home_service_book' THEN
   revised:=replace(definition,'and approved and subscription_expires_at','and approved and exists(select 1 from public.profiles hp where hp.id=home_service_providers.account_id and hp.approval_status in (''pending'',''approved'')) and subscription_expires_at');
  ELSE
   revised:=replace(definition,'p.approved and p.subscription_expires_at','p.approved and exists(select 1 from public.profiles hp where hp.id=p.account_id and hp.approval_status in (''pending'',''approved'')) and p.subscription_expires_at');
  END IF;
  IF revised=definition THEN RAISE EXCEPTION 'Unexpected definition %',item.fn; END IF;
  EXECUTE revised;
 END LOOP;
 FOR item IN SELECT * FROM pg_policies WHERE (schemaname='public' AND policyname IN ('home_request_patient_read','home_location_patient_read')) OR (schemaname='storage' AND policyname IN ('home_documents_provider_read','home_documents_provider_upload')) LOOP
  c:=replace(item.qual,'p.approved','p.approved AND EXISTS (SELECT 1 FROM public.profiles hp WHERE hp.id = p.account_id AND hp.approval_status IN (''pending'',''approved''))');
  k:=replace(item.with_check,'p.approved','p.approved AND EXISTS (SELECT 1 FROM public.profiles hp WHERE hp.id = p.account_id AND hp.approval_status IN (''pending'',''approved''))');
  IF c IS NOT DISTINCT FROM item.qual AND k IS NOT DISTINCT FROM item.with_check THEN RAISE EXCEPTION 'Unexpected policy %',item.policyname; END IF;
  EXECUTE format('ALTER POLICY %I ON %I.%I%s%s',item.policyname,item.schemaname,item.tablename,case when c is not null then ' USING ('||c||')' else '' end,case when k is not null then ' WITH CHECK ('||k||')' else '' end);
 END LOOP;
END $hader$;
