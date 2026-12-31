-- فريقين في التقارير: الفنيين (yaamur) و مدارة (madara)
-- المسجد وبيانات التقرير مشتركة، والملاحظات (البنود والصور) لكل فريق لحاله.
-- المدير يشوف الفريقين. إضافة فقط: كل البيانات الحالية تصير لفريق الفنيين بدون أي تغيير.

-- 1) فريق المستخدم
alter table public.profiles add column if not exists team text not null default 'yaamur';
do $$ begin
  alter table public.profiles add constraint profiles_team_check check (team in ('yaamur','madara'));
exception when duplicate_object then null; end $$;

-- 2) فريق الملاحظة + مين أنشأها
alter table public.report_issues add column if not exists team text not null default 'yaamur';
alter table public.report_issues add column if not exists created_by uuid default auth.uid();
do $$ begin
  alter table public.report_issues add constraint report_issues_team_check check (team in ('yaamur','madara'));
exception when duplicate_object then null; end $$;
create index if not exists report_issues_team_idx on public.report_issues(report_id, team);

-- 3) التقرير: حالة مدارة لحالها + فريق التقرير الختامي
alter table public.reports add column if not exists team text;               -- للختامي فقط (null = تقرير معاينة مشترك)
alter table public.reports add column if not exists madara_status text not null default 'draft';
alter table public.reports add column if not exists madara_completed_at timestamptz;
update public.reports set team = 'yaamur' where report_kind = 'final' and team is null;

-- 4) دوال مساعدة
create or replace function public.app_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and trim(role) = 'admin');
$$;
create or replace function public.app_team() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select team from public.profiles where id = auth.uid()), 'yaamur');
$$;

-- 5) أي ملاحظة جديدة تاخذ فريق صاحبها (المدير يقدر يحدد الفريق)
create or replace function public.report_issues_set_team() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.created_by is null then new.created_by := auth.uid(); end if;
  if auth.uid() is not null and not public.app_is_admin() then
    new.team := public.app_team();
  end if;
  return new;
end $$;
drop trigger if exists report_issues_set_team on public.report_issues;
create trigger report_issues_set_team before insert on public.report_issues
  for each row execute function public.report_issues_set_team();

-- 6) مين يشوف الملاحظات: المدير الكل، والباقي فريقه بس
--    (بدون تسجيل دخول = ملاحظات الفنيين فقط، نفس الوضع السابق لربط رقم الطلب)
drop policy if exists "Anyone can view report issues" on public.report_issues;
drop policy if exists "team view report issues" on public.report_issues;
create policy "team view report issues" on public.report_issues for select using (
  public.app_is_admin()
  or (auth.uid() is not null and team = public.app_team())
  or (auth.uid() is null and team = 'yaamur')
);

drop policy if exists "Anyone can view issue items" on public.issue_items;
drop policy if exists "team view issue items" on public.issue_items;
create policy "team view issue items" on public.issue_items for select using (
  exists (select 1 from public.report_issues ri where ri.id = issue_items.issue_id)
);

drop policy if exists "Anyone can view issue photos" on public.issue_photos;
drop policy if exists "team view issue photos" on public.issue_photos;
create policy "team view issue photos" on public.issue_photos for select using (
  exists (select 1 from public.report_issues ri where ri.id = issue_photos.issue_id)
);

drop policy if exists "Anyone can view issue item inclusions" on public.issue_item_inclusions;
drop policy if exists "team view issue item inclusions" on public.issue_item_inclusions;
create policy "team view issue item inclusions" on public.issue_item_inclusions for select using (
  exists (select 1 from public.issue_items ii where ii.id = issue_item_inclusions.issue_item_id)
);

-- 7) صاحب الملاحظة يعدّلها ويحذفها حتى لو التقرير مو باسمه (مدارة داخل تقرير فني)
drop policy if exists "creator update report issues" on public.report_issues;
create policy "creator update report issues" on public.report_issues for update using (created_by = auth.uid());
drop policy if exists "creator delete report issues" on public.report_issues;
create policy "creator delete report issues" on public.report_issues for delete using (created_by = auth.uid());

drop policy if exists "creator update issue items" on public.issue_items;
create policy "creator update issue items" on public.issue_items for update using (
  exists (select 1 from public.report_issues ri where ri.id = issue_items.issue_id and ri.created_by = auth.uid()));
drop policy if exists "creator delete issue items" on public.issue_items;
create policy "creator delete issue items" on public.issue_items for delete using (
  exists (select 1 from public.report_issues ri where ri.id = issue_items.issue_id and ri.created_by = auth.uid()));

drop policy if exists "creator update issue photos" on public.issue_photos;
create policy "creator update issue photos" on public.issue_photos for update using (
  exists (select 1 from public.report_issues ri where ri.id = issue_photos.issue_id and ri.created_by = auth.uid()));
drop policy if exists "creator delete issue photos" on public.issue_photos;
create policy "creator delete issue photos" on public.issue_photos for delete using (
  exists (select 1 from public.report_issues ri where ri.id = issue_photos.issue_id and ri.created_by = auth.uid()));
