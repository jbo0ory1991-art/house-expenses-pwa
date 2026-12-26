-- قفل أقسام مصاريف بناء البيت: حالة قفل كل قسم مرتبطة بحساب المالك،
-- حتى تبقى بعد إغلاق التطبيق وتظهر على أي جهاز يدخل منه.
-- جدول منفصل تماماً، لا يلمس جداول مصروفي ولا جدول المصاريف.
create table if not exists public.house_section_locks (
  user_id uuid not null references auth.users(id) on delete cascade,
  section text not null check (section in ('cube','structure','finishing')),
  locked boolean not null default false,
  locked_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, section)
);

create or replace function public.house_section_locks_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists house_section_locks_set_updated_at on public.house_section_locks;
create trigger house_section_locks_set_updated_at
before update on public.house_section_locks
for each row execute function public.house_section_locks_set_updated_at();

alter table public.house_section_locks enable row level security;

revoke all on public.house_section_locks from anon;
grant select, insert, update, delete on public.house_section_locks to authenticated;

drop policy if exists "house_section_locks_owner_all" on public.house_section_locks;
create policy "house_section_locks_owner_all"
on public.house_section_locks
for all
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);
