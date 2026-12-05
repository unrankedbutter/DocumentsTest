-- Docs live rooms schema.
--
-- Run this once in the Supabase SQL editor, then copy the project URL and the
-- public anon key into config.js.
--
-- Security note: this demo lets anyone holding the anon key read and write
-- rooms. Room codes are unguessable, but the anon key is public in a static
-- site. For production, replace these policies with authenticated policies
-- (Supabase Auth) and restrict access by owner/member ids.

create table if not exists public.rooms (
  code text primary key,
  state jsonb not null,
  revision bigint not null default 1,
  owner_id text,
  updated_at timestamptz not null default now()
);

create index if not exists rooms_updated_at_idx on public.rooms (updated_at desc);

alter table public.rooms enable row level security;

-- RLS policies decide which rows are visible, but the API roles also need
-- table privileges. Without these grants every request fails with
-- "permission denied for table rooms" (42501).
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.rooms to anon, authenticated;

drop policy if exists "rooms read" on public.rooms;
drop policy if exists "rooms insert" on public.rooms;
drop policy if exists "rooms update" on public.rooms;
drop policy if exists "rooms delete" on public.rooms;

create policy "rooms read" on public.rooms
  for select using (true);

create policy "rooms insert" on public.rooms
  for insert with check (true);

create policy "rooms update" on public.rooms
  for update using (true) with check (true);

create policy "rooms delete" on public.rooms
  for delete using (true);

-- Optional: keep abandoned rooms from piling up. Supabase's pg_cron extension
-- can run this every day.
-- delete from public.rooms where updated_at < now() - interval '30 days';

-- ---------------------------------------------------------------------------
-- Profiles: display name + picture chosen after the first sign-in.
--
-- The unique username_lower column is what makes "type a name that is not
-- already taken" work across devices. Photos are stored as small data URLs so
-- no storage bucket is required.
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  username_lower text not null unique,
  avatar text,
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

grant select, insert, update on public.profiles to anon, authenticated;

drop policy if exists "profiles read" on public.profiles;
drop policy if exists "profiles insert own" on public.profiles;
drop policy if exists "profiles update own" on public.profiles;

-- Anyone can check whether a name is available. Only the signed-in owner can
-- create or change their own row.
create policy "profiles read" on public.profiles
  for select using (true);

create policy "profiles insert own" on public.profiles
  for insert to authenticated with check (auth.uid() = id);

create policy "profiles update own" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

