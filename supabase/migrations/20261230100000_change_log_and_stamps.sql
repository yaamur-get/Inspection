-- سجل التعديلات على التقرير (عشان يوصل المدير إيميل بالتعديلات بعد الاكتمال)
alter table public.reports add column if not exists completed_at timestamptz;

create table if not exists public.report_changes (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete cascade,
  user_id uuid,
  user_label text,
  description text not null,
  created_at timestamptz not null default now()
);
create index if not exists report_changes_report_idx on public.report_changes(report_id, created_at);
alter table public.report_changes enable row level security;
drop policy if exists "report_changes read" on public.report_changes;
create policy "report_changes read" on public.report_changes for select to authenticated using (true);
drop policy if exists "report_changes insert" on public.report_changes;
create policy "report_changes insert" on public.report_changes for insert to authenticated with check (true);

-- مكتبة الأختام المحفوظة (إحسان وغيرها) بدل رفعها كل مرة
create table if not exists public.stamps (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  url text not null,
  created_by uuid,
  created_at timestamptz not null default now()
);
alter table public.stamps enable row level security;
drop policy if exists "stamps read" on public.stamps;
create policy "stamps read" on public.stamps for select to authenticated using (true);
drop policy if exists "stamps insert" on public.stamps;
create policy "stamps insert" on public.stamps for insert to authenticated with check (true);
drop policy if exists "stamps delete" on public.stamps;
create policy "stamps delete" on public.stamps for delete to authenticated using (true);
