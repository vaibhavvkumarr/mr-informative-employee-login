-- Run this once: Supabase > SQL Editor > New query > paste everything > Run.
-- It makes the table that holds each account's video list. Running it again is harmless.

create table if not exists public.registers (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data       json not null,
  rev        integer not null default 1,
  updated_at timestamptz not null default now()
);

-- Each person can only see and change their own list
alter table public.registers enable row level security;

drop policy if exists "read own register" on public.registers;
create policy "read own register" on public.registers
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "add own register" on public.registers;
create policy "add own register" on public.registers
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "change own register" on public.registers;
create policy "change own register" on public.registers
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.registers from anon, authenticated;
grant select, insert, update on public.registers to authenticated;
