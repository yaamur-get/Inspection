-- التقرير الختامي: نسخة من تقرير المعاينة + صور «بعد التنفيذ»
-- إضافة فقط (ما يغيّر أي بيانات موجودة)

-- نوع التقرير: معاينة (الافتراضي لكل التقارير الحالية) أو ختامي
alter table public.reports
  add column if not exists report_kind text not null default 'inspection';

do $$ begin
  alter table public.reports
    add constraint reports_report_kind_check check (report_kind in ('inspection', 'final'));
exception when duplicate_object then null; end $$;

-- التقرير الختامي مرتبط بتقرير المعاينة اللي انبنى منه
alter table public.reports
  add column if not exists source_report_id uuid references public.reports(id) on delete set null;

create index if not exists reports_source_report_id_idx on public.reports(source_report_id);

-- مرحلة الصورة: قبل (الافتراضي لكل الصور الحالية) أو بعد التنفيذ
alter table public.issue_photos
  add column if not exists phase text not null default 'before';

do $$ begin
  alter table public.issue_photos
    add constraint issue_photos_phase_check check (phase in ('before', 'after'));
exception when duplicate_object then null; end $$;
