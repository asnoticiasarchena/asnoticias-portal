alter table public.ad_click_events
drop constraint if exists ad_click_events_placement_check;

alter table public.ad_click_events
add constraint ad_click_events_placement_check
check (placement in ('asnoticias_whatsapp', 'artali_energy', 'asnoticias_house'));

drop policy if exists "Anyone can register ad clicks" on public.ad_click_events;
create policy "Anyone can register ad clicks"
on public.ad_click_events
for insert
to anon, authenticated
with check (
  placement in ('asnoticias_whatsapp', 'artali_energy', 'asnoticias_house')
  and (user_id is null or user_id = (select auth.uid()))
);
