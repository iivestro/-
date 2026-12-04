alter table public.portal_offers add column audience text not null
  check (audience in ('doctor','medical_center'));
grant insert (audience) on public.portal_offers to authenticated;
alter policy read_portal_offers on public.portal_offers using (
  exists (select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.approval_status = 'approved'
      and (p.role = 'admin' or p.role = portal_offers.audience))
);
