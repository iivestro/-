create table public.portal_offers (
  id uuid primary key default gen_random_uuid(),
  body text not null check (length(btrim(body)) between 1 and 4000),
  published_at timestamptz not null default now()
);
create index portal_offers_publication on public.portal_offers (published_at desc, id desc);
alter table public.portal_offers enable row level security;
revoke all on public.portal_offers from public, anon, authenticated;
grant select, insert (body) on public.portal_offers to authenticated;
create policy read_portal_offers on public.portal_offers for select to authenticated
using (exists (select 1 from public.profiles
  where id = (select auth.uid()) and approval_status = 'approved'
    and role in ('admin', 'doctor', 'medical_center')));
create policy publish_portal_offers on public.portal_offers for insert to authenticated
with check ((select public.is_admin()));
