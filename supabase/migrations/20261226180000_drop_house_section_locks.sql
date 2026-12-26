-- تراجع كامل عن قفل الأقسام بطلب المالك: فتح أي قفل قائم أولاً
-- حتى لا يبقى قسم عالقاً، ثم حذف جدول القفل ودالته نهائياً.
-- لا يلمس جداول مصروفي ولا جدول المصاريف إطلاقاً.
do $$
begin
  if to_regclass('public.house_section_locks') is not null then
    update public.house_section_locks
    set locked = false, locked_at = null
    where locked;
  end if;
end
$$;

drop table if exists public.house_section_locks;
drop function if exists public.house_section_locks_set_updated_at();
