-- Applied to production 2026-12-01.
CREATE OR REPLACE FUNCTION public.balsam_push_device(p_subscription jsonb, p_enable boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE u uuid:=auth.uid(); sid text:=auth.jwt()->>'session_id'; s uuid; ep text:=p_subscription->>'endpoint';
BEGIN
 IF u IS NULL OR sid IS NULL OR sid !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
  RAISE EXCEPTION 'Active session required' USING ERRCODE='42501';
 END IF;
 s:=sid::uuid;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions x JOIN auth.users a ON a.id=x.user_id WHERE x.id=s AND x.user_id=u AND (x.not_after IS NULL OR x.not_after>now()) AND (a.banned_until IS NULL OR a.banned_until<=now())) THEN
  RAISE EXCEPTION 'Active session required' USING ERRCODE='42501';
 END IF;
 IF p_enable IS NULL OR jsonb_typeof(p_subscription) IS DISTINCT FROM 'object' OR octet_length(p_subscription::text)>6000 THEN
  RAISE EXCEPTION 'Invalid subscription' USING ERRCODE='22023';
 END IF;
 IF ep IS NULL OR length(ep)>4096 OR ep !~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|([a-z0-9-]+[.])*push[.]apple[.]com|([a-z0-9-]+[.])*notify[.]windows[.]com)/[^[:space:]]+$' THEN
  RAISE EXCEPTION 'Unsupported push endpoint' USING ERRCODE='22023';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(ep,0));
 IF NOT p_enable THEN
  DELETE FROM private.balsam_push_devices WHERE endpoint=ep AND user_id=u;
  RETURN;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=u AND (p.approval_status='approved' OR (p.approval_status='pending' AND EXISTS(SELECT 1 FROM public.home_service_providers h WHERE h.account_id=u AND h.approved)))) THEN
  RAISE EXCEPTION 'Approved account required' USING ERRCODE='42501';
 END IF;
 IF coalesce(p_subscription#>>'{keys,p256dh}','') !~ '^[A-Za-z0-9_-]{87}=?$' OR coalesce(p_subscription#>>'{keys,auth}','') !~ '^[A-Za-z0-9_-]{22}={0,2}$' THEN
  RAISE EXCEPTION 'Invalid subscription' USING ERRCODE='22023';
 END IF;
 IF EXISTS(SELECT 1 FROM private.balsam_push_devices WHERE endpoint=ep AND user_id<>u) THEN
  RAISE EXCEPTION 'Device already bound; create a fresh browser subscription' USING ERRCODE='42501';
 END IF;
 DELETE FROM private.balsam_push_devices WHERE endpoint=ep AND user_id=u AND session_id<>s;
 INSERT INTO private.balsam_push_devices(user_id,session_id,endpoint,subscription) VALUES(u,s,ep,p_subscription)
 ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription
 WHERE balsam_push_devices.user_id=u AND balsam_push_devices.session_id=s;
END
$function$;
