-- إضافة نوع مصروف رابع «أخرى» (other) لأمور لا هي مواد ولا عمال ولا آليات،
-- مثل غداء العمال والضيافة والأوراق. آمنة لإعادة التشغيل: تُسقط قيد النوع
-- إن وجد ثم تعيد إنشاءه بالقيم الأربع، دون لمس أي صف أو جدول آخر أو RLS.
alter table public.house_expenses
  drop constraint if exists house_expenses_type_check;

alter table public.house_expenses
  add constraint house_expenses_type_check
  check (type in ('materials', 'labor', 'machinery', 'other'));
