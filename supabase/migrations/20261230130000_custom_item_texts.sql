-- كتابة حرة: اسم البند والمسبب والمواصفة بصياغة الفني (اختيارية، تظهر بدل اختيار القائمة)
alter table public.issue_items add column if not exists custom_sub_name text;
alter table public.issue_items add column if not exists custom_cause text;
alter table public.issue_items add column if not exists custom_spec text;
alter table public.issue_items add column if not exists custom_unit text;

-- بند احتياطي تحت كل بند رئيسي: يختاره البرنامج لما الفني يكتب اسم البند بنفسه
insert into public.sub_items (main_item_id, name, name_ar, unit, unit_ar, unit_price)
select m.id, 'Other (custom)', 'بند آخر (مكتوب)', 'unit', 'عدد', 1
from public.main_items m
where not exists (select 1 from public.sub_items s where s.main_item_id = m.id and s.name = 'Other (custom)');
