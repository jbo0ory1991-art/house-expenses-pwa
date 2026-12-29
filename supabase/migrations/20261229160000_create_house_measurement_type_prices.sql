-- السعر العام لكل نوع عمل في قسم الذرعات: سعر متر واحد يُكتب من الخارج
-- فيشمل كل ذرعات ذلك النوع في كل الأماكن، وسعر الذرعة الخاص في
-- house_measurements.unit_price يتجاوزه لتلك الذرعة فقط إن وُجد.
-- جدول جديد منفصل تماماً داخل مشروع مصروفي، لا يمس جداول مصروفي
-- ولا house_expenses ولا جداول الذرعات الحالية، والتكلفة تقديرية
-- للاطلاع فقط ولا تنضاف للمصاريف أبداً.
-- work_type مفتاح النوع الجاهز (porcelain_floor...) أو «custom:الاسم»
-- للنوع المخصص حتى يكون لكل مخصص سعره العام وحده.

create table if not exists public.house_measurement_type_prices (
  user_id uuid not null references auth.users(id) on delete cascade,
  work_type text not null check (length(trim(work_type)) > 0 and length(work_type) <= 200),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, work_type)
);

drop trigger if exists house_measurement_type_prices_set_updated_at
  on public.house_measurement_type_prices;
create trigger house_measurement_type_prices_set_updated_at
before update on public.house_measurement_type_prices
for each row execute function public.house_measurements_set_updated_at();

alter table public.house_measurement_type_prices enable row level security;

revoke all on public.house_measurement_type_prices from anon;
grant select, insert, update, delete
  on public.house_measurement_type_prices to authenticated;

drop policy if exists "house_measurement_type_prices_owner_all"
  on public.house_measurement_type_prices;
create policy "house_measurement_type_prices_owner_all"
on public.house_measurement_type_prices
for all
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);
