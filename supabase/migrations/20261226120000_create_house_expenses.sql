create table if not exists public.house_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  section text not null check (section in ('cube','structure','finishing')),
  type text not null check (type in ('materials','labor','machinery')),
  amount numeric(14,2) not null check (amount > 0),
  description text not null check (length(trim(description)) > 0),
  expense_date date not null default current_date,
  note text not null default '',
  invoice_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists house_expenses_user_date_idx
  on public.house_expenses (user_id, expense_date desc, created_at desc);

create or replace function public.house_expenses_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists house_expenses_set_updated_at on public.house_expenses;
create trigger house_expenses_set_updated_at
before update on public.house_expenses
for each row execute function public.house_expenses_set_updated_at();

alter table public.house_expenses enable row level security;

revoke all on public.house_expenses from anon;
grant select, insert, update, delete on public.house_expenses to authenticated;

drop policy if exists "house_expenses_owner_all" on public.house_expenses;
create policy "house_expenses_owner_all"
on public.house_expenses
for all
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

insert into storage.buckets (id, name, public)
values ('house-invoices', 'house-invoices', false)
on conflict (id) do update set public = false;

drop policy if exists "house_invoices_owner_select" on storage.objects;
create policy "house_invoices_owner_select"
on storage.objects for select to authenticated
using (bucket_id = 'house-invoices' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "house_invoices_owner_insert" on storage.objects;
create policy "house_invoices_owner_insert"
on storage.objects for insert to authenticated
with check (bucket_id = 'house-invoices' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "house_invoices_owner_update" on storage.objects;
create policy "house_invoices_owner_update"
on storage.objects for update to authenticated
using (bucket_id = 'house-invoices' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'house-invoices' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "house_invoices_owner_delete" on storage.objects;
create policy "house_invoices_owner_delete"
on storage.objects for delete to authenticated
using (bucket_id = 'house-invoices' and (storage.foldername(name))[1] = auth.uid()::text);
