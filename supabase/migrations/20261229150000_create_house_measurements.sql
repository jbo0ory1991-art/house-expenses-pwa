-- قسم الذرعات في تطبيق مصاريف بناء البيت: أماكن معزولة وذرعات كل مكان
-- (سيراميك وبورسلين ولبخ وصبغ وغيرها) بمساحات وكمية شراء وكلفة تقديرية.
-- جداول جديدة منفصلة تماماً داخل مشروع مصروفي، لا تمس جداول مصروفي
-- ولا house_expenses ولا house_section_locks، ولا تنضاف الذرعات للمصاريف.

create table if not exists public.house_measurement_spaces (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  length_m numeric(10,2) check (length_m is null or length_m > 0),
  width_m numeric(10,2) check (width_m is null or width_m > 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists house_measurement_spaces_user_idx
  on public.house_measurement_spaces (user_id, sort_order, created_at);

create table if not exists public.house_measurements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  space_id uuid not null references public.house_measurement_spaces(id) on delete cascade,
  work_type text not null check (work_type in (
    'porcelain_floor', 'ceramic_wall', 'ceramic_floor', 'plaster',
    'paint', 'insulation', 'skirting', 'custom'
  )),
  custom_type text not null default '',
  length_m numeric(10,2) not null check (length_m > 0),
  width_m numeric(10,2) not null check (width_m > 0),
  opening_length_m numeric(10,2) check (opening_length_m is null or opening_length_m > 0),
  opening_width_m numeric(10,2) check (opening_width_m is null or opening_width_m > 0),
  waste_percent numeric(5,2) not null default 0 check (waste_percent >= 0 and waste_percent <= 100),
  unit_price numeric(14,2) check (unit_price is null or unit_price >= 0),
  status text not null default 'planned' check (status in ('planned', 'purchased', 'done')),
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((opening_length_m is null) = (opening_width_m is null)),
  check (
    opening_length_m is null
    or opening_length_m * opening_width_m <= length_m * width_m
  ),
  check (work_type <> 'custom' or length(trim(custom_type)) > 0)
);

create index if not exists house_measurements_user_space_idx
  on public.house_measurements (user_id, space_id, created_at);

-- علامة بذر الأماكن الجاهزة: تُكتب مرة واحدة لحساب المالك فلا تتكرر
-- الأماكن عند كل فتح ولا تعود إن حذفها كلها.
create table if not exists public.house_measurement_seed (
  user_id uuid primary key references auth.users(id) on delete cascade,
  seeded_at timestamptz not null default now()
);

create or replace function public.house_measurements_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists house_measurement_spaces_set_updated_at on public.house_measurement_spaces;
create trigger house_measurement_spaces_set_updated_at
before update on public.house_measurement_spaces
for each row execute function public.house_measurements_set_updated_at();

drop trigger if exists house_measurements_set_updated_at on public.house_measurements;
create trigger house_measurements_set_updated_at
before update on public.house_measurements
for each row execute function public.house_measurements_set_updated_at();

alter table public.house_measurement_spaces enable row level security;
alter table public.house_measurements enable row level security;
alter table public.house_measurement_seed enable row level security;

revoke all on public.house_measurement_spaces from anon;
revoke all on public.house_measurements from anon;
revoke all on public.house_measurement_seed from anon;
grant select, insert, update, delete on public.house_measurement_spaces to authenticated;
grant select, insert, update, delete on public.house_measurements to authenticated;
grant select, insert, update, delete on public.house_measurement_seed to authenticated;

drop policy if exists "house_measurement_spaces_owner_all" on public.house_measurement_spaces;
create policy "house_measurement_spaces_owner_all"
on public.house_measurement_spaces
for all
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "house_measurements_owner_all" on public.house_measurements;
create policy "house_measurements_owner_all"
on public.house_measurements
for all
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "house_measurement_seed_owner_all" on public.house_measurement_seed;
create policy "house_measurement_seed_owner_all"
on public.house_measurement_seed
for all
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);
