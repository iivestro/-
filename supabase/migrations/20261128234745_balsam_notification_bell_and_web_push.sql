create extension if not exists pg_net;
create table private.balsam_push_devices (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null references auth.sessions(id) on delete cascade,
 endpoint text not null unique,
 subscription jsonb not null
);
create index balsam_push_devices_user on private.balsam_push_devices(user_id);
create index balsam_push_devices_session on private.balsam_push_devices(session_id);
create table private.balsam_push_jobs (
 id bigint generated always as identity primary key,
 device_id uuid not null references private.balsam_push_devices(id) on delete cascade,
 notification_id uuid not null references public.notifications(id) on delete cascade,
 due_at timestamptz not null default now(),
 attempts smallint not null default 0,
 unique(device_id, notification_id)
);
create index balsam_push_jobs_due on private.balsam_push_jobs(due_at);
create index balsam_push_jobs_notification on private.balsam_push_jobs(notification_id);
alter table private.balsam_push_devices enable row level security;
alter table private.balsam_push_jobs enable row level security;
revoke all on private.balsam_push_devices,private.balsam_push_jobs from public,anon,authenticated;

create function private.balsam_notify_booking() returns trigger language plpgsql security definer set search_path='' as $$
declare recipient uuid;
begin
 if tg_op='INSERT' and new.status='pending' then
  if tg_table_name='appointments' then
   select profile_id into recipient from public.doctors where id=new.doctor_id;
   else
   select profile_id into recipient from public.center_doctors where id=new.center_doctor_id;
   insert into public.notifications(user_id,title,message)
    select profile_id,'طلب حجز جديد','افتح حجوزات المركز لمراجعة الطلب.' from public.medical_centers
    where id=new.center_id and profile_id is not null and profile_id is distinct from recipient;
  end if;
  if recipient is not null then
   insert into public.notifications(user_id,title,message) values(recipient,'طلب حجز جديد','افتح قائمة الحجوزات لمراجعة الطلب.');
  end if;
 elsif tg_op='UPDATE' and new.status in ('approved','confirmed') and
 (old.status not in ('approved','confirmed') or old.appointment_at is distinct from new.appointment_at) then
  insert into public.notifications(user_id,title,message) values(new.patient_id,'تم تأكيد موعدك','افتح حجوزاتي للاطلاع على وقت الحضور.');
 end if;
 return new;
end $$;
create trigger balsam_doctor_booking_notice after insert or update of status,appointment_at on public.appointments for each row execute function private.balsam_notify_booking();
create trigger balsam_center_booking_notice after insert or update of status,appointment_at on public.center_appointments for each row execute function private.balsam_notify_booking();

create function private.balsam_queue_notice() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.balsam_push_jobs(device_id,notification_id)
 select id,new.id from private.balsam_push_devices where user_id=new.user_id;
 return new;
end $$;
create trigger balsam_push_new_notice after insert on public.notifications for each row execute function private.balsam_queue_notice();

create function public.balsam_push_device(p_subscription jsonb,p_enable boolean) returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); s uuid:=(auth.jwt()->>'session_id')::uuid; ep text:=p_subscription->>'endpoint';
begin
 if u is null or not exists(select 1 from auth.sessions where id=s and user_id=u) then raise exception 'Active session required'; end if;
 if ep is null or length(ep)>4096 or ep !~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|([a-z0-9-]+[.])*push[.]apple[.]com|([a-z0-9-]+[.])*notify[.]windows[.]com)/[^[:space:]]+$' then raise exception 'Unsupported push endpoint'; end if;
 perform pg_advisory_xact_lock(hashtextextended(ep,0));
 if not p_enable then
  delete from private.balsam_push_devices where endpoint=ep and user_id=u; return;
 end if;
 if octet_length(p_subscription::text)>6000 or coalesce(p_subscription#>>'{keys,p256dh}','') !~ '^[A-Za-z0-9_-]{87}=?$' or coalesce(p_subscription#>>'{keys,auth}','') !~ '^[A-Za-z0-9_-]{22}={0,2}$' then raise exception 'Invalid subscription'; end if;
 delete from private.balsam_push_devices where endpoint=ep and (user_id<>u or session_id<>s);
 insert into private.balsam_push_devices(user_id,session_id,endpoint,subscription) values(u,s,ep,p_subscription)
 on conflict(endpoint) do update set subscription=excluded.subscription;
end $$;
revoke all on function public.balsam_push_device(jsonb,boolean) from public,anon;
grant execute on function public.balsam_push_device(jsonb,boolean) to authenticated;

create function public.balsam_push_keys(candidate jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('balsam-vapid',0));
 select decrypted_secret::jsonb into result from vault.decrypted_secrets where name='balsam_vapid';
 if result is null then perform vault.create_secret(candidate::text,'balsam_vapid'); result:=candidate; end if;
 return result;
end $$;
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'balsam_push_runner');
create function public.balsam_push_claim(runner text) returns table(job bigint,subscription jsonb) language plpgsql security definer set search_path='' as $$
begin
 if runner is null or runner is distinct from (select decrypted_secret from vault.decrypted_secrets where name='balsam_push_runner') then raise exception 'Unauthorized'; end if;
 delete from private.balsam_push_jobs where attempts>=5 and due_at<=now();
 return query with batch as (
  select j.id from private.balsam_push_jobs j where j.due_at<=now() and j.attempts<5 order by j.due_at limit 50 for update skip locked
 ), leased as (
  update private.balsam_push_jobs j set attempts=j.attempts+1,due_at=now()+interval '2 minutes'*(j.attempts+1) from batch where j.id=batch.id returning j.id,j.device_id
 ) select l.id,d.subscription from leased l join private.balsam_push_devices d on d.id=l.device_id;
end $$;
create function public.balsam_push_finish(job bigint,expired boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if expired then delete from private.balsam_push_devices where id=(select device_id from private.balsam_push_jobs where id=job);
 else delete from private.balsam_push_jobs where id=job; end if;
end $$;
revoke all on function public.balsam_push_keys(jsonb),public.balsam_push_claim(text),public.balsam_push_finish(bigint,boolean) from public,anon,authenticated;
grant execute on function public.balsam_push_keys(jsonb),public.balsam_push_claim(text),public.balsam_push_finish(bigint,boolean) to service_role;
revoke all on function private.balsam_notify_booking(),private.balsam_queue_notice() from public,anon,authenticated;
select cron.schedule('balsam-send-push','* * * * *',$job$
 select net.http_post(url:='https://oejkeqlqkwdfropylxsv.supabase.co/functions/v1/balsam-push',body:='{"action":"dispatch"}'::jsonb,
 headers:=jsonb_build_object('Content-Type','application/json','X-Balsam-Runner',(select decrypted_secret from vault.decrypted_secrets where name='balsam_push_runner')),timeout_milliseconds:=30000)
 where exists(select 1 from private.balsam_push_jobs where due_at<=now())
$job$);
create function public.balsam_notice_read(notice uuid) returns void language sql security definer set search_path='' as $$
 update public.notifications set is_read=true where id=notice and user_id=(select auth.uid()) and is_read=false;
$$;
revoke all on function public.balsam_notice_read(uuid) from public,anon;
grant execute on function public.balsam_notice_read(uuid) to authenticated;
