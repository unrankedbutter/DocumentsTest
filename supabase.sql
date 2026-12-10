<<<<<<< HEAD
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
-- Profiles: display name + optional picture.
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

create unique index if not exists profiles_username_ci_unique
  on public.profiles (lower(username));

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

-- ---------------------------------------------------------------------------
-- Friends and direct party invitations.

create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friend_requests_not_self check (sender_id <> recipient_id),
  constraint friend_requests_pair_unique unique (sender_id, recipient_id)
);

create index if not exists friend_requests_recipient_pending_idx
  on public.friend_requests (recipient_id, created_at desc) where status = 'pending';
create index if not exists friend_requests_sender_pending_idx
  on public.friend_requests (sender_id, created_at desc) where status = 'pending';

create table if not exists public.friendships (
  user_id uuid not null references auth.users(id) on delete cascade,
  friend_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  constraint friendships_not_self check (user_id <> friend_id)
);

create index if not exists friendships_friend_id_idx on public.friendships (friend_id);

alter table public.friend_requests enable row level security;
alter table public.friendships enable row level security;

revoke all on public.friend_requests, public.friendships from anon, authenticated;
grant select on public.friend_requests, public.friendships to authenticated;

drop policy if exists "friend requests participants read" on public.friend_requests;
create policy "friend requests participants read" on public.friend_requests
  for select to authenticated
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

drop policy if exists "users read own friendships" on public.friendships;
create policy "users read own friendships" on public.friendships
  for select to authenticated using (auth.uid() = user_id);

create table if not exists public.friend_presence (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  context text not null default 'Document',
  game_id text,
  game_name text,
  party_room_code text,
  party_id text,
  party_status text,
  updated_at timestamptz not null default now()
);

create index if not exists friend_presence_user_updated_idx
  on public.friend_presence (user_id, updated_at desc);

alter table public.friend_presence enable row level security;
revoke all on public.friend_presence from anon, authenticated;
grant select, insert, update, delete on public.friend_presence to authenticated;

drop policy if exists "friends read presence" on public.friend_presence;
create policy "friends read presence" on public.friend_presence
  for select to authenticated
  using (
    auth.uid() = user_id
    or exists (
      select 1 from public.friendships
      where user_id = auth.uid() and friend_id = friend_presence.user_id
    )
  );

drop policy if exists "users manage own presence" on public.friend_presence;
create policy "users manage own presence" on public.friend_presence
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create or replace function public.send_friend_request(p_target_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to add friends.'; end if;
  if p_target_id is null or p_target_id = auth.uid() then raise exception 'Choose another account.'; end if;
  if not exists (select 1 from public.profiles where id = p_target_id) then
    raise exception 'That profile could not be found.';
  end if;
  if exists (
    select 1 from public.friendships
    where user_id = auth.uid() and friend_id = p_target_id
  ) then raise exception 'You are already friends.'; end if;
  if exists (
    select 1 from public.friend_requests
    where sender_id = p_target_id and recipient_id = auth.uid() and status = 'pending'
  ) then raise exception 'This person already sent you a request. Accept it in Friends.'; end if;

  insert into public.friend_requests as existing (sender_id, recipient_id, status)
  values (auth.uid(), p_target_id, 'pending')
  on conflict (sender_id, recipient_id) do update
    set status = 'pending', updated_at = now()
    where existing.status = 'declined'
  returning id into v_id;

  if v_id is null then raise exception 'A request is already pending.'; end if;
  return v_id;
end;
$$;

create or replace function public.respond_friend_request(p_request_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.friend_requests%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in to respond to friend requests.'; end if;
  select * into v_request from public.friend_requests
    where id = p_request_id and recipient_id = auth.uid() and status = 'pending'
    for update;
  if not found then raise exception 'This friend request is no longer available.'; end if;

  if p_accept then
    insert into public.friendships (user_id, friend_id)
    values (v_request.sender_id, v_request.recipient_id),
           (v_request.recipient_id, v_request.sender_id)
    on conflict do nothing;
    update public.friend_requests set status = 'accepted', updated_at = now() where id = v_request.id;
  else
    update public.friend_requests set status = 'declined', updated_at = now() where id = v_request.id;
  end if;
end;
$$;

create or replace function public.remove_friend(p_friend_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Sign in to manage friends.'; end if;
  update public.friend_requests
    set status = 'declined', updated_at = now()
    where status = 'accepted'
      and ((sender_id = auth.uid() and recipient_id = p_friend_id)
        or (sender_id = p_friend_id and recipient_id = auth.uid()));
  delete from public.friendships
    where (user_id = auth.uid() and friend_id = p_friend_id)
       or (user_id = p_friend_id and friend_id = auth.uid());
  delete from public.friend_requests
    where status = 'pending'
      and ((sender_id = auth.uid() and recipient_id = p_friend_id)
        or (sender_id = p_friend_id and recipient_id = auth.uid()));
end;
$$;

create table if not exists public.party_invites (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  room_code text not null references public.rooms(code) on delete cascade,
  party_id text not null,
  game_id text not null,
  game_name text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  constraint party_invites_not_self check (sender_id <> recipient_id),
  constraint party_invites_unique unique (sender_id, recipient_id, party_id)
);

create index if not exists party_invites_recipient_pending_idx
  on public.party_invites (recipient_id, created_at desc) where status = 'pending';

alter table public.party_invites enable row level security;
revoke all on public.party_invites from anon, authenticated;
grant select on public.party_invites to authenticated;

drop policy if exists "party invites participants read" on public.party_invites;
create policy "party invites participants read" on public.party_invites
  for select to authenticated
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

create table if not exists public.party_join_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  host_id uuid not null references auth.users(id) on delete cascade,
  room_code text not null references public.rooms(code) on delete cascade,
  party_id text not null,
  game_id text not null,
  game_name text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'joined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint party_join_requests_not_self check (requester_id <> host_id),
  constraint party_join_requests_unique unique (requester_id, host_id, party_id)
);

alter table public.party_join_requests alter column room_code drop not null;
alter table public.party_join_requests alter column party_id drop not null;
alter table public.party_join_requests alter column game_id drop not null;
alter table public.party_join_requests alter column game_name drop not null;

create unique index if not exists party_join_requests_no_party_pending_idx
  on public.party_join_requests (requester_id, host_id)
  where party_id is null and status = 'pending';

create index if not exists party_join_requests_host_pending_idx
  on public.party_join_requests (host_id, created_at desc) where status = 'pending';
create index if not exists party_join_requests_requester_idx
  on public.party_join_requests (requester_id, created_at desc);

alter table public.party_join_requests enable row level security;
revoke all on public.party_join_requests from anon, authenticated;
grant select on public.party_join_requests to authenticated;

drop policy if exists "party join request participants read" on public.party_join_requests;
create policy "party join request participants read" on public.party_join_requests
  for select to authenticated
  using (auth.uid() = requester_id or auth.uid() = host_id);

create table if not exists public.party_action_cooldowns (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_action_at timestamptz
);

alter table public.party_action_cooldowns enable row level security;
revoke all on public.party_action_cooldowns from anon, authenticated;

create or replace function public.take_party_action_cooldown()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_last_action_at timestamptz;
  v_wait_seconds integer;
begin
  if auth.uid() is null then raise exception 'Sign in to send party requests.'; end if;

  insert into public.party_action_cooldowns (user_id, last_action_at)
  values (auth.uid(), null)
  on conflict (user_id) do nothing;

  select last_action_at into v_last_action_at
    from public.party_action_cooldowns
    where user_id = auth.uid()
    for update;

  if v_last_action_at is not null and v_last_action_at > now() - interval '10 seconds' then
    v_wait_seconds := ceil(extract(epoch from (v_last_action_at + interval '10 seconds' - now())))::integer;
    raise exception 'Please wait % seconds before sending another party request.', v_wait_seconds;
  end if;

  update public.party_action_cooldowns set last_action_at = now() where user_id = auth.uid();
end;
$$;

create or replace function public.send_party_invite(
  p_target_id uuid,
  p_room_code text,
  p_party_id text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_state jsonb;
  v_invite_id uuid;
  v_room_owner text;
begin
  if auth.uid() is null then raise exception 'Sign in to invite friends to a party.'; end if;
  if p_target_id is null or p_target_id = auth.uid() then raise exception 'Choose another account.'; end if;
  if not exists (
    select 1 from public.friendships
    where user_id = auth.uid() and friend_id = p_target_id
  ) then raise exception 'You can only invite friends.'; end if;

  select state, owner_id into v_state, v_room_owner
    from public.rooms where code = upper(trim(p_room_code));
  if v_state is null then raise exception 'The shared room no longer exists.'; end if;
  if v_state #>> '{party,id}' is distinct from p_party_id
     or v_state #>> '{party,status}' is distinct from 'lobby'
     or v_state #>> '{party,hostId}' is distinct from v_room_owner
     or (
       v_state #>> '{party,hostAccountId}' is distinct from auth.uid()::text
       and (
         v_state #>> '{party,settings,allowMemberInvites}' is distinct from 'true'
         or not exists (
           select 1
           from jsonb_array_elements(coalesce(v_state #> '{party,members}', '[]'::jsonb)) as party_member
           where party_member ->> 'accountId' = auth.uid()::text
         )
       )
     ) then
    raise exception 'Only the host or a party member allowed to invite can invite to this lobby.';
  end if;

  perform public.take_party_action_cooldown();

  insert into public.party_invites
    (sender_id, recipient_id, room_code, party_id, game_id, game_name, status, created_at)
  values (
    auth.uid(), p_target_id, upper(trim(p_room_code)), p_party_id,
    v_state #>> '{party,gameId}', v_state #>> '{party,gameName}', 'pending', now()
  )
  on conflict (sender_id, recipient_id, party_id) do update
    set room_code = excluded.room_code,
        game_id = excluded.game_id,
        game_name = excluded.game_name,
        status = 'pending',
        created_at = now()
  returning id into v_invite_id;
  return v_invite_id;
end;
$$;

create or replace function public.send_party_join_request(
  p_host_id uuid,
  p_room_code text,
  p_party_id text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_state jsonb;
  v_request_id uuid;
  v_room_owner text;
  v_max_players integer;
begin
  if auth.uid() is null then raise exception 'Sign in to request to join a party.'; end if;
  if p_host_id is null or p_host_id = auth.uid() then raise exception 'Choose another account.'; end if;
  if not exists (
    select 1 from public.friendships
    where user_id = auth.uid() and friend_id = p_host_id
  ) then raise exception 'You can only request to join a friend.'; end if;

  if nullif(trim(p_room_code), '') is null and p_party_id is null then
    perform public.take_party_action_cooldown();
    insert into public.party_join_requests as existing
      (requester_id, host_id, room_code, party_id, game_id, game_name, status, created_at, updated_at)
    values (auth.uid(), p_host_id, null, null, null, null, 'pending', now(), now())
    on conflict (requester_id, host_id) where party_id is null and status = 'pending'
      do update set created_at = now(), updated_at = now()
    returning id into v_request_id;
    return v_request_id;
  end if;
  if nullif(trim(p_room_code), '') is null or p_party_id is null then
    raise exception 'The party details are incomplete.';
  end if;

  select state, owner_id into v_state, v_room_owner
    from public.rooms where code = upper(trim(p_room_code));
  if v_state is null then raise exception 'The shared room no longer exists.'; end if;
  if v_state #>> '{party,id}' is distinct from p_party_id
     or v_state #>> '{party,status}' is distinct from 'lobby'
     or v_state #>> '{party,hostId}' is distinct from v_room_owner
     or v_state #>> '{party,hostAccountId}' is distinct from p_host_id::text then
    raise exception 'That friend is not hosting an active party lobby.';
  end if;

  if coalesce(v_state #>> '{party,maxPlayers}', '') ~ '^[0-9]+$' then
    v_max_players := (v_state #>> '{party,maxPlayers}')::integer;
  else
    v_max_players := 0;
  end if;
  if v_max_players > 0
     and jsonb_array_length(coalesce(v_state #> '{party,members}', '[]'::jsonb)) >= v_max_players then
    raise exception 'That party is full.';
  end if;

  perform public.take_party_action_cooldown();

  insert into public.party_join_requests as existing
    (requester_id, host_id, room_code, party_id, game_id, game_name, status, created_at, updated_at)
  values (
    auth.uid(), p_host_id, upper(trim(p_room_code)), p_party_id,
    v_state #>> '{party,gameId}', v_state #>> '{party,gameName}', 'pending', now(), now()
  )
  on conflict (requester_id, host_id, party_id) do update
    set room_code = excluded.room_code,
        game_id = excluded.game_id,
        game_name = excluded.game_name,
        status = 'pending',
        created_at = now(),
        updated_at = now()
    where existing.status = 'declined'
  returning id into v_request_id;

  if v_request_id is null then raise exception 'A party request is already pending or accepted.'; end if;
  return v_request_id;
end;
$$;

create or replace function public.respond_party_join_request(p_request_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.party_join_requests%rowtype;
  v_state jsonb;
  v_max_players integer;
begin
  if auth.uid() is null then raise exception 'Sign in to respond to party requests.'; end if;
  select * into v_request from public.party_join_requests
    where id = p_request_id and host_id = auth.uid() and status = 'pending'
    for update;
  if not found then raise exception 'This party request is no longer available.'; end if;

  if p_accept then
    if not exists (
      select 1 from public.friendships
      where user_id = auth.uid() and friend_id = v_request.requester_id
    ) then raise exception 'You are no longer friends with this person.'; end if;

    select state into v_state from public.rooms where code = v_request.room_code;
    if v_state is null
       or v_state #>> '{party,id}' is distinct from v_request.party_id
       or v_state #>> '{party,status}' is distinct from 'lobby'
       or v_state #>> '{party,hostAccountId}' is distinct from auth.uid()::text then
      raise exception 'This party is no longer accepting players.';
    end if;

    if coalesce(v_state #>> '{party,maxPlayers}', '') ~ '^[0-9]+$' then
      v_max_players := (v_state #>> '{party,maxPlayers}')::integer;
    else
      v_max_players := 0;
    end if;
    if v_max_players > 0
       and jsonb_array_length(coalesce(v_state #> '{party,members}', '[]'::jsonb)) >= v_max_players then
      raise exception 'This party is full.';
    end if;

    update public.party_join_requests set status = 'accepted', updated_at = now() where id = v_request.id;
  else
    update public.party_join_requests set status = 'declined', updated_at = now() where id = v_request.id;
  end if;
end;
$$;

create or replace function public.accept_party_start_request(
  p_request_id uuid,
  p_room_code text,
  p_party_id text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.party_join_requests%rowtype;
  v_state jsonb;
  v_room_owner text;
  v_max_players integer;
begin
  if auth.uid() is null then raise exception 'Sign in to accept party requests.'; end if;
  select * into v_request from public.party_join_requests
    where id = p_request_id and host_id = auth.uid() and status = 'pending' and party_id is null
    for update;
  if not found then raise exception 'This party request is no longer available.'; end if;

  if not exists (
    select 1 from public.friendships
    where user_id = auth.uid() and friend_id = v_request.requester_id
  ) then raise exception 'You are no longer friends with this person.'; end if;

  select state, owner_id into v_state, v_room_owner
    from public.rooms where code = upper(trim(p_room_code));
  if v_state is null
     or v_room_owner is distinct from auth.uid()::text
     or v_state #>> '{party,id}' is distinct from p_party_id
     or v_state #>> '{party,status}' is distinct from 'lobby'
     or v_state #>> '{party,hostId}' is distinct from v_room_owner
     or v_state #>> '{party,hostAccountId}' is distinct from auth.uid()::text then
    raise exception 'Create a party lobby before accepting this request.';
  end if;

  if coalesce(v_state #>> '{party,maxPlayers}', '') ~ '^[0-9]+$' then
    v_max_players := (v_state #>> '{party,maxPlayers}')::integer;
  else
    v_max_players := 0;
  end if;
  if v_max_players > 0
     and jsonb_array_length(coalesce(v_state #> '{party,members}', '[]'::jsonb)) >= v_max_players then
    raise exception 'This party is full.';
  end if;

  update public.party_join_requests
    set room_code = upper(trim(p_room_code)),
        party_id = p_party_id,
        game_id = v_state #>> '{party,gameId}',
        game_name = v_state #>> '{party,gameName}',
        status = 'accepted',
        updated_at = now()
    where id = v_request.id;
end;
$$;

create or replace function public.complete_party_join_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Sign in to join a party.'; end if;
  update public.party_join_requests
    set status = 'joined', updated_at = now()
    where id = p_request_id and requester_id = auth.uid() and status = 'accepted';
  if not found then raise exception 'This party request was not accepted or is no longer available.'; end if;
end;
$$;

create or replace function public.respond_party_invite(p_invite_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invite public.party_invites%rowtype;
  v_state jsonb;
  v_party jsonb;
  v_max_players integer;
begin
  if auth.uid() is null then raise exception 'Sign in to respond to party invites.'; end if;
  select * into v_invite from public.party_invites
    where id = p_invite_id and recipient_id = auth.uid() and status = 'pending'
    for update;
  if not found then raise exception 'This party invite is no longer available.'; end if;

  if p_accept then
    select state into v_state from public.rooms where code = v_invite.room_code;
    v_party := v_state -> 'party';
    if v_party is null
       or v_party ->> 'id' is distinct from v_invite.party_id
       or v_party ->> 'status' is distinct from 'lobby' then
      raise exception 'This party is no longer accepting players.';
    end if;
    if coalesce(v_party ->> 'maxPlayers', '') ~ '^[0-9]+$' then
      v_max_players := (v_party ->> 'maxPlayers')::integer;
    else
      v_max_players := 0;
    end if;
    if v_max_players > 0 and jsonb_array_length(coalesce(v_party -> 'members', '[]'::jsonb)) >= v_max_players then
      raise exception 'This party is full.';
    end if;
    update public.party_invites set status = 'accepted' where id = v_invite.id;
  else
    update public.party_invites set status = 'declined' where id = v_invite.id;
  end if;
end;
$$;

revoke all on function public.send_friend_request(uuid) from public;
revoke all on function public.respond_friend_request(uuid, boolean) from public;
revoke all on function public.remove_friend(uuid) from public;
revoke all on function public.send_party_invite(uuid, text, text) from public;
revoke all on function public.take_party_action_cooldown() from public;
revoke all on function public.send_party_join_request(uuid, text, text) from public;
revoke all on function public.respond_party_join_request(uuid, boolean) from public;
revoke all on function public.accept_party_start_request(uuid, text, text) from public;
revoke all on function public.complete_party_join_request(uuid) from public;
revoke all on function public.respond_party_invite(uuid, boolean) from public;
grant execute on function public.send_friend_request(uuid) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.send_party_invite(uuid, text, text) to authenticated;
grant execute on function public.send_party_join_request(uuid, text, text) to authenticated;
grant execute on function public.respond_party_join_request(uuid, boolean) to authenticated;
grant execute on function public.accept_party_start_request(uuid, text, text) to authenticated;
grant execute on function public.complete_party_join_request(uuid) to authenticated;
grant execute on function public.respond_party_invite(uuid, boolean) to authenticated;

=======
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
-- Profiles: display name + optional picture.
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

create unique index if not exists profiles_username_ci_unique
  on public.profiles (lower(username));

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

-- ---------------------------------------------------------------------------
-- Friends and direct party invitations.

create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friend_requests_not_self check (sender_id <> recipient_id),
  constraint friend_requests_pair_unique unique (sender_id, recipient_id)
);

create index if not exists friend_requests_recipient_pending_idx
  on public.friend_requests (recipient_id, created_at desc) where status = 'pending';
create index if not exists friend_requests_sender_pending_idx
  on public.friend_requests (sender_id, created_at desc) where status = 'pending';

create table if not exists public.friendships (
  user_id uuid not null references auth.users(id) on delete cascade,
  friend_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  constraint friendships_not_self check (user_id <> friend_id)
);

create index if not exists friendships_friend_id_idx on public.friendships (friend_id);

alter table public.friend_requests enable row level security;
alter table public.friendships enable row level security;

revoke all on public.friend_requests, public.friendships from anon, authenticated;
grant select on public.friend_requests, public.friendships to authenticated;

drop policy if exists "friend requests participants read" on public.friend_requests;
create policy "friend requests participants read" on public.friend_requests
  for select to authenticated
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

drop policy if exists "users read own friendships" on public.friendships;
create policy "users read own friendships" on public.friendships
  for select to authenticated using (auth.uid() = user_id);

create table if not exists public.friend_presence (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  context text not null default 'Document',
  game_id text,
  game_name text,
  party_room_code text,
  party_id text,
  party_status text,
  updated_at timestamptz not null default now()
);

create index if not exists friend_presence_user_updated_idx
  on public.friend_presence (user_id, updated_at desc);

alter table public.friend_presence enable row level security;
revoke all on public.friend_presence from anon, authenticated;
grant select, insert, update, delete on public.friend_presence to authenticated;

drop policy if exists "friends read presence" on public.friend_presence;
create policy "friends read presence" on public.friend_presence
  for select to authenticated
  using (
    auth.uid() = user_id
    or exists (
      select 1 from public.friendships
      where user_id = auth.uid() and friend_id = friend_presence.user_id
    )
  );

drop policy if exists "users manage own presence" on public.friend_presence;
create policy "users manage own presence" on public.friend_presence
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create or replace function public.send_friend_request(p_target_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to add friends.'; end if;
  if p_target_id is null or p_target_id = auth.uid() then raise exception 'Choose another account.'; end if;
  if not exists (select 1 from public.profiles where id = p_target_id) then
    raise exception 'That profile could not be found.';
  end if;
  if exists (
    select 1 from public.friendships
    where user_id = auth.uid() and friend_id = p_target_id
  ) then raise exception 'You are already friends.'; end if;
  if exists (
    select 1 from public.friend_requests
    where sender_id = p_target_id and recipient_id = auth.uid() and status = 'pending'
  ) then raise exception 'This person already sent you a request. Accept it in Friends.'; end if;

  insert into public.friend_requests as existing (sender_id, recipient_id, status)
  values (auth.uid(), p_target_id, 'pending')
  on conflict (sender_id, recipient_id) do update
    set status = 'pending', updated_at = now()
    where existing.status = 'declined'
  returning id into v_id;

  if v_id is null then raise exception 'A request is already pending.'; end if;
  return v_id;
end;
$$;

create or replace function public.respond_friend_request(p_request_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.friend_requests%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in to respond to friend requests.'; end if;
  select * into v_request from public.friend_requests
    where id = p_request_id and recipient_id = auth.uid() and status = 'pending'
    for update;
  if not found then raise exception 'This friend request is no longer available.'; end if;

  if p_accept then
    insert into public.friendships (user_id, friend_id)
    values (v_request.sender_id, v_request.recipient_id),
           (v_request.recipient_id, v_request.sender_id)
    on conflict do nothing;
    update public.friend_requests set status = 'accepted', updated_at = now() where id = v_request.id;
  else
    update public.friend_requests set status = 'declined', updated_at = now() where id = v_request.id;
  end if;
end;
$$;

create or replace function public.remove_friend(p_friend_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Sign in to manage friends.'; end if;
  update public.friend_requests
    set status = 'declined', updated_at = now()
    where status = 'accepted'
      and ((sender_id = auth.uid() and recipient_id = p_friend_id)
        or (sender_id = p_friend_id and recipient_id = auth.uid()));
  delete from public.friendships
    where (user_id = auth.uid() and friend_id = p_friend_id)
       or (user_id = p_friend_id and friend_id = auth.uid());
  delete from public.friend_requests
    where status = 'pending'
      and ((sender_id = auth.uid() and recipient_id = p_friend_id)
        or (sender_id = p_friend_id and recipient_id = auth.uid()));
end;
$$;

create table if not exists public.party_invites (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  room_code text not null references public.rooms(code) on delete cascade,
  party_id text not null,
  game_id text not null,
  game_name text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  constraint party_invites_not_self check (sender_id <> recipient_id),
  constraint party_invites_unique unique (sender_id, recipient_id, party_id)
);

create index if not exists party_invites_recipient_pending_idx
  on public.party_invites (recipient_id, created_at desc) where status = 'pending';

alter table public.party_invites enable row level security;
revoke all on public.party_invites from anon, authenticated;
grant select on public.party_invites to authenticated;

drop policy if exists "party invites participants read" on public.party_invites;
create policy "party invites participants read" on public.party_invites
  for select to authenticated
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

create table if not exists public.party_join_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  host_id uuid not null references auth.users(id) on delete cascade,
  room_code text not null references public.rooms(code) on delete cascade,
  party_id text not null,
  game_id text not null,
  game_name text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'joined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint party_join_requests_not_self check (requester_id <> host_id),
  constraint party_join_requests_unique unique (requester_id, host_id, party_id)
);

alter table public.party_join_requests alter column room_code drop not null;
alter table public.party_join_requests alter column party_id drop not null;
alter table public.party_join_requests alter column game_id drop not null;
alter table public.party_join_requests alter column game_name drop not null;

create unique index if not exists party_join_requests_no_party_pending_idx
  on public.party_join_requests (requester_id, host_id)
  where party_id is null and status = 'pending';

create index if not exists party_join_requests_host_pending_idx
  on public.party_join_requests (host_id, created_at desc) where status = 'pending';
create index if not exists party_join_requests_requester_idx
  on public.party_join_requests (requester_id, created_at desc);

alter table public.party_join_requests enable row level security;
revoke all on public.party_join_requests from anon, authenticated;
grant select on public.party_join_requests to authenticated;

drop policy if exists "party join request participants read" on public.party_join_requests;
create policy "party join request participants read" on public.party_join_requests
  for select to authenticated
  using (auth.uid() = requester_id or auth.uid() = host_id);

create table if not exists public.party_action_cooldowns (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_action_at timestamptz
);

alter table public.party_action_cooldowns enable row level security;
revoke all on public.party_action_cooldowns from anon, authenticated;

create or replace function public.take_party_action_cooldown()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_last_action_at timestamptz;
  v_wait_seconds integer;
begin
  if auth.uid() is null then raise exception 'Sign in to send party requests.'; end if;

  insert into public.party_action_cooldowns (user_id, last_action_at)
  values (auth.uid(), null)
  on conflict (user_id) do nothing;

  select last_action_at into v_last_action_at
    from public.party_action_cooldowns
    where user_id = auth.uid()
    for update;

  if v_last_action_at is not null and v_last_action_at > now() - interval '10 seconds' then
    v_wait_seconds := ceil(extract(epoch from (v_last_action_at + interval '10 seconds' - now())))::integer;
    raise exception 'Please wait % seconds before sending another party request.', v_wait_seconds;
  end if;

  update public.party_action_cooldowns set last_action_at = now() where user_id = auth.uid();
end;
$$;

create or replace function public.send_party_invite(
  p_target_id uuid,
  p_room_code text,
  p_party_id text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_state jsonb;
  v_invite_id uuid;
  v_room_owner text;
begin
  if auth.uid() is null then raise exception 'Sign in to invite friends to a party.'; end if;
  if p_target_id is null or p_target_id = auth.uid() then raise exception 'Choose another account.'; end if;
  if not exists (
    select 1 from public.friendships
    where user_id = auth.uid() and friend_id = p_target_id
  ) then raise exception 'You can only invite friends.'; end if;

  select state, owner_id into v_state, v_room_owner
    from public.rooms where code = upper(trim(p_room_code));
  if v_state is null then raise exception 'The shared room no longer exists.'; end if;
  if v_state #>> '{party,id}' is distinct from p_party_id
     or v_state #>> '{party,status}' is distinct from 'lobby'
     or v_state #>> '{party,hostId}' is distinct from v_room_owner
     or (
       v_state #>> '{party,hostAccountId}' is distinct from auth.uid()::text
       and (
         v_state #>> '{party,settings,allowMemberInvites}' is distinct from 'true'
         or not exists (
           select 1
           from jsonb_array_elements(coalesce(v_state #> '{party,members}', '[]'::jsonb)) as party_member
           where party_member ->> 'accountId' = auth.uid()::text
         )
       )
     ) then
    raise exception 'Only the host or a party member allowed to invite can invite to this lobby.';
  end if;

  perform public.take_party_action_cooldown();

  insert into public.party_invites
    (sender_id, recipient_id, room_code, party_id, game_id, game_name, status, created_at)
  values (
    auth.uid(), p_target_id, upper(trim(p_room_code)), p_party_id,
    v_state #>> '{party,gameId}', v_state #>> '{party,gameName}', 'pending', now()
  )
  on conflict (sender_id, recipient_id, party_id) do update
    set room_code = excluded.room_code,
        game_id = excluded.game_id,
        game_name = excluded.game_name,
        status = 'pending',
        created_at = now()
  returning id into v_invite_id;
  return v_invite_id;
end;
$$;

create or replace function public.send_party_join_request(
  p_host_id uuid,
  p_room_code text,
  p_party_id text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_state jsonb;
  v_request_id uuid;
  v_room_owner text;
  v_max_players integer;
begin
  if auth.uid() is null then raise exception 'Sign in to request to join a party.'; end if;
  if p_host_id is null or p_host_id = auth.uid() then raise exception 'Choose another account.'; end if;
  if not exists (
    select 1 from public.friendships
    where user_id = auth.uid() and friend_id = p_host_id
  ) then raise exception 'You can only request to join a friend.'; end if;

  if nullif(trim(p_room_code), '') is null and p_party_id is null then
    perform public.take_party_action_cooldown();
    insert into public.party_join_requests as existing
      (requester_id, host_id, room_code, party_id, game_id, game_name, status, created_at, updated_at)
    values (auth.uid(), p_host_id, null, null, null, null, 'pending', now(), now())
    on conflict (requester_id, host_id) where party_id is null and status = 'pending'
      do update set created_at = now(), updated_at = now()
    returning id into v_request_id;
    return v_request_id;
  end if;
  if nullif(trim(p_room_code), '') is null or p_party_id is null then
    raise exception 'The party details are incomplete.';
  end if;

  select state, owner_id into v_state, v_room_owner
    from public.rooms where code = upper(trim(p_room_code));
  if v_state is null then raise exception 'The shared room no longer exists.'; end if;
  if v_state #>> '{party,id}' is distinct from p_party_id
     or v_state #>> '{party,status}' is distinct from 'lobby'
     or v_state #>> '{party,hostId}' is distinct from v_room_owner
     or v_state #>> '{party,hostAccountId}' is distinct from p_host_id::text then
    raise exception 'That friend is not hosting an active party lobby.';
  end if;

  if coalesce(v_state #>> '{party,maxPlayers}', '') ~ '^[0-9]+$' then
    v_max_players := (v_state #>> '{party,maxPlayers}')::integer;
  else
    v_max_players := 0;
  end if;
  if v_max_players > 0
     and jsonb_array_length(coalesce(v_state #> '{party,members}', '[]'::jsonb)) >= v_max_players then
    raise exception 'That party is full.';
  end if;

  perform public.take_party_action_cooldown();

  insert into public.party_join_requests as existing
    (requester_id, host_id, room_code, party_id, game_id, game_name, status, created_at, updated_at)
  values (
    auth.uid(), p_host_id, upper(trim(p_room_code)), p_party_id,
    v_state #>> '{party,gameId}', v_state #>> '{party,gameName}', 'pending', now(), now()
  )
  on conflict (requester_id, host_id, party_id) do update
    set room_code = excluded.room_code,
        game_id = excluded.game_id,
        game_name = excluded.game_name,
        status = 'pending',
        created_at = now(),
        updated_at = now()
    where existing.status = 'declined'
  returning id into v_request_id;

  if v_request_id is null then raise exception 'A party request is already pending or accepted.'; end if;
  return v_request_id;
end;
$$;

create or replace function public.respond_party_join_request(p_request_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.party_join_requests%rowtype;
  v_state jsonb;
  v_max_players integer;
begin
  if auth.uid() is null then raise exception 'Sign in to respond to party requests.'; end if;
  select * into v_request from public.party_join_requests
    where id = p_request_id and host_id = auth.uid() and status = 'pending'
    for update;
  if not found then raise exception 'This party request is no longer available.'; end if;

  if p_accept then
    if not exists (
      select 1 from public.friendships
      where user_id = auth.uid() and friend_id = v_request.requester_id
    ) then raise exception 'You are no longer friends with this person.'; end if;

    select state into v_state from public.rooms where code = v_request.room_code;
    if v_state is null
       or v_state #>> '{party,id}' is distinct from v_request.party_id
       or v_state #>> '{party,status}' is distinct from 'lobby'
       or v_state #>> '{party,hostAccountId}' is distinct from auth.uid()::text then
      raise exception 'This party is no longer accepting players.';
    end if;

    if coalesce(v_state #>> '{party,maxPlayers}', '') ~ '^[0-9]+$' then
      v_max_players := (v_state #>> '{party,maxPlayers}')::integer;
    else
      v_max_players := 0;
    end if;
    if v_max_players > 0
       and jsonb_array_length(coalesce(v_state #> '{party,members}', '[]'::jsonb)) >= v_max_players then
      raise exception 'This party is full.';
    end if;

    update public.party_join_requests set status = 'accepted', updated_at = now() where id = v_request.id;
  else
    update public.party_join_requests set status = 'declined', updated_at = now() where id = v_request.id;
  end if;
end;
$$;

create or replace function public.accept_party_start_request(
  p_request_id uuid,
  p_room_code text,
  p_party_id text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.party_join_requests%rowtype;
  v_state jsonb;
  v_room_owner text;
  v_max_players integer;
begin
  if auth.uid() is null then raise exception 'Sign in to accept party requests.'; end if;
  select * into v_request from public.party_join_requests
    where id = p_request_id and host_id = auth.uid() and status = 'pending' and party_id is null
    for update;
  if not found then raise exception 'This party request is no longer available.'; end if;

  if not exists (
    select 1 from public.friendships
    where user_id = auth.uid() and friend_id = v_request.requester_id
  ) then raise exception 'You are no longer friends with this person.'; end if;

  select state, owner_id into v_state, v_room_owner
    from public.rooms where code = upper(trim(p_room_code));
  if v_state is null
     or v_room_owner is distinct from auth.uid()::text
     or v_state #>> '{party,id}' is distinct from p_party_id
     or v_state #>> '{party,status}' is distinct from 'lobby'
     or v_state #>> '{party,hostId}' is distinct from v_room_owner
     or v_state #>> '{party,hostAccountId}' is distinct from auth.uid()::text then
    raise exception 'Create a party lobby before accepting this request.';
  end if;

  if coalesce(v_state #>> '{party,maxPlayers}', '') ~ '^[0-9]+$' then
    v_max_players := (v_state #>> '{party,maxPlayers}')::integer;
  else
    v_max_players := 0;
  end if;
  if v_max_players > 0
     and jsonb_array_length(coalesce(v_state #> '{party,members}', '[]'::jsonb)) >= v_max_players then
    raise exception 'This party is full.';
  end if;

  update public.party_join_requests
    set room_code = upper(trim(p_room_code)),
        party_id = p_party_id,
        game_id = v_state #>> '{party,gameId}',
        game_name = v_state #>> '{party,gameName}',
        status = 'accepted',
        updated_at = now()
    where id = v_request.id;
end;
$$;

create or replace function public.complete_party_join_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Sign in to join a party.'; end if;
  update public.party_join_requests
    set status = 'joined', updated_at = now()
    where id = p_request_id and requester_id = auth.uid() and status = 'accepted';
  if not found then raise exception 'This party request was not accepted or is no longer available.'; end if;
end;
$$;

create or replace function public.respond_party_invite(p_invite_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invite public.party_invites%rowtype;
  v_state jsonb;
  v_party jsonb;
  v_max_players integer;
begin
  if auth.uid() is null then raise exception 'Sign in to respond to party invites.'; end if;
  select * into v_invite from public.party_invites
    where id = p_invite_id and recipient_id = auth.uid() and status = 'pending'
    for update;
  if not found then raise exception 'This party invite is no longer available.'; end if;

  if p_accept then
    select state into v_state from public.rooms where code = v_invite.room_code;
    v_party := v_state -> 'party';
    if v_party is null
       or v_party ->> 'id' is distinct from v_invite.party_id
       or v_party ->> 'status' is distinct from 'lobby' then
      raise exception 'This party is no longer accepting players.';
    end if;
    if coalesce(v_party ->> 'maxPlayers', '') ~ '^[0-9]+$' then
      v_max_players := (v_party ->> 'maxPlayers')::integer;
    else
      v_max_players := 0;
    end if;
    if v_max_players > 0 and jsonb_array_length(coalesce(v_party -> 'members', '[]'::jsonb)) >= v_max_players then
      raise exception 'This party is full.';
    end if;
    update public.party_invites set status = 'accepted' where id = v_invite.id;
  else
    update public.party_invites set status = 'declined' where id = v_invite.id;
  end if;
end;
$$;

revoke all on function public.send_friend_request(uuid) from public;
revoke all on function public.respond_friend_request(uuid, boolean) from public;
revoke all on function public.remove_friend(uuid) from public;
revoke all on function public.send_party_invite(uuid, text, text) from public;
revoke all on function public.take_party_action_cooldown() from public;
revoke all on function public.send_party_join_request(uuid, text, text) from public;
revoke all on function public.respond_party_join_request(uuid, boolean) from public;
revoke all on function public.accept_party_start_request(uuid, text, text) from public;
revoke all on function public.complete_party_join_request(uuid) from public;
revoke all on function public.respond_party_invite(uuid, boolean) from public;
grant execute on function public.send_friend_request(uuid) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.send_party_invite(uuid, text, text) to authenticated;
grant execute on function public.send_party_join_request(uuid, text, text) to authenticated;
grant execute on function public.respond_party_join_request(uuid, boolean) to authenticated;
grant execute on function public.accept_party_start_request(uuid, text, text) to authenticated;
grant execute on function public.complete_party_join_request(uuid) to authenticated;
grant execute on function public.respond_party_invite(uuid, boolean) to authenticated;

>>>>>>> ca57b9e3a1d65f787735b211f47cb8e324597d31
