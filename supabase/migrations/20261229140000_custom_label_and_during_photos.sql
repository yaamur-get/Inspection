-- صياغة يكتبها الفني للبند (اختيارية) تظهر في التقرير بدل الاسم التلقائي
alter table public.issue_items add column if not exists custom_label text;

-- صور «أثناء التنفيذ» (اختيارية) في التقرير الختامي
alter table public.issue_photos drop constraint if exists issue_photos_phase_check;
alter table public.issue_photos
  add constraint issue_photos_phase_check check (phase in ('before', 'during', 'after'));

-- ختم/شعار اختياري يظهر في رأس صفحات التقرير (مثل منصة إحسان)
alter table public.reports add column if not exists stamp_url text;
