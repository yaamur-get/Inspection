-- كتابة حرة: اسم البند والمسبب والمواصفة بصياغة الفني (اختيارية، تظهر بدل اختيار القائمة)
alter table public.issue_items add column if not exists custom_sub_name text;
alter table public.issue_items add column if not exists custom_cause text;
alter table public.issue_items add column if not exists custom_spec text;
