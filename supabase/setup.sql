-- =====================================================================
--  Player's Handbook — shared notes
--  Run this once: Supabase dashboard → SQL Editor → New query → paste → Run.
--  Safe to re-run: it drops and recreates only its own policies/triggers.
-- =====================================================================

-- ---------- tables ----------
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 40),
  is_admin     boolean not null default false,
  created_at   timestamptz not null default now()
);

create table if not exists public.campaigns (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 80),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.sessions (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  number      int  not null check (number >= 0),
  title       text check (title is null or length(title) <= 120),
  played_on   date,
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (campaign_id, number)
);

create table if not exists public.notes (
  id         uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  author_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body       text not null check (length(trim(body)) between 1 and 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sessions_campaign_idx on public.sessions(campaign_id);
create index if not exists notes_session_idx     on public.notes(session_id);

-- ---------- helpers ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$$;

-- every new login account gets a profile; Josh's account is the admin
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, is_admin)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), initcap(split_part(new.email, '@', 1))),
    lower(new.email) = 'joshcronin540@gmail.com'
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- accounts created before this script ran
insert into public.profiles (id, display_name, is_admin)
select id, initcap(split_part(email, '@', 1)), lower(email) = 'joshcronin540@gmail.com'
from auth.users
on conflict (id) do update set is_admin = excluded.is_admin;

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists notes_touch on public.notes;
create trigger notes_touch before update on public.notes
  for each row execute function public.touch_updated_at();

-- ---------- permissions ----------
alter table public.profiles  enable row level security;
alter table public.campaigns enable row level security;
alter table public.sessions  enable row level security;
alter table public.notes     enable row level security;

-- signed-out visitors get nothing
revoke all on public.profiles, public.campaigns, public.sessions, public.notes from anon;

-- only these columns can ever be changed after creation
revoke update on public.profiles, public.sessions, public.notes from authenticated;
grant  update (display_name)              on public.profiles to authenticated;
grant  update (number, title, played_on)  on public.sessions to authenticated;
grant  update (body)                      on public.notes    to authenticated;

do $$ declare p record; begin
  for p in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename in ('profiles','campaigns','sessions','notes')
  loop execute format('drop policy %I on public.%I', p.policyname, p.tablename); end loop;
end $$;

-- everyone signed in can read everything
create policy "signed in can read" on public.profiles  for select to authenticated using (true);
create policy "signed in can read" on public.campaigns for select to authenticated using (true);
create policy "signed in can read" on public.sessions  for select to authenticated using (true);
create policy "signed in can read" on public.notes     for select to authenticated using (true);

-- profiles: rename yourself (the admin can rename anyone)
create policy "rename self or admin" on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

-- campaigns: admin only
create policy "admin adds"    on public.campaigns for insert to authenticated with check (public.is_admin());
create policy "admin edits"   on public.campaigns for update to authenticated using (public.is_admin());
create policy "admin deletes" on public.campaigns for delete to authenticated using (public.is_admin());

-- sessions: any player can add one; its creator or the admin can edit; only the admin deletes
create policy "players add"        on public.sessions for insert to authenticated with check (created_by = auth.uid());
create policy "creator/admin edit" on public.sessions for update to authenticated using (created_by = auth.uid() or public.is_admin());
create policy "admin deletes"      on public.sessions for delete to authenticated using (public.is_admin());

-- notes: write your own; edit/delete your own; the admin can edit/delete any
create policy "players add own"     on public.notes for insert to authenticated with check (author_id = auth.uid());
create policy "author/admin edit"   on public.notes for update to authenticated using (author_id = auth.uid() or public.is_admin());
create policy "author/admin delete" on public.notes for delete to authenticated using (author_id = auth.uid() or public.is_admin());

-- ---------- admin password reset (no email needed) ----------
-- Lets the admin set a player's password from the site's account menu.
create or replace function public.admin_set_password(target_email text, new_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'Only the admin can reset passwords'; end if;
  if length(coalesce(new_password, '')) < 8 then raise exception 'Use at least 8 characters'; end if;
  update auth.users
     set encrypted_password = crypt(new_password, gen_salt('bf')), updated_at = now()
   where lower(email) = lower(trim(target_email));
  if not found then raise exception 'No player has that email'; end if;
end $$;
revoke all on function public.admin_set_password(text, text) from public, anon;
grant execute on function public.admin_set_password(text, text) to authenticated;

-- ---------- characters (character builder) ----------
-- Each player sees and edits their own characters; the admin can see (and delete) everyone's.
create table if not exists public.characters (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 80),
  summary    text check (summary is null or length(summary) <= 200),
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists characters_owner_idx on public.characters(owner_id);
drop trigger if exists characters_touch on public.characters;
create trigger characters_touch before update on public.characters
  for each row execute function public.touch_updated_at();

alter table public.characters enable row level security;
revoke all on public.characters from anon;
revoke update on public.characters from authenticated;
grant  update (name, summary, data) on public.characters to authenticated;
drop policy if exists "owner or admin reads" on public.characters;
drop policy if exists "owner adds"          on public.characters;
drop policy if exists "owner edits"         on public.characters;
drop policy if exists "owner/admin deletes" on public.characters;
create policy "owner or admin reads" on public.characters for select to authenticated using (owner_id = auth.uid() or public.is_admin());
create policy "owner adds"          on public.characters for insert to authenticated with check (owner_id = auth.uid());
create policy "owner edits"         on public.characters for update to authenticated using (owner_id = auth.uid());
create policy "owner/admin deletes" on public.characters for delete to authenticated using (owner_id = auth.uid() or public.is_admin());

-- =====================================================================
--  Campaign members, and party money
--  Players are added to campaigns by the admin. A character can belong to one campaign.
--  Money moves only through the functions below, so the rules (two approvals, no overdrawing)
--  can't be bypassed from the browser.
-- =====================================================================

-- ---------- campaign members ----------
create table if not exists public.campaign_members (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  added_at    timestamptz not null default now(),
  primary key (campaign_id, user_id)
);
alter table public.campaign_members enable row level security;
revoke all on public.campaign_members from anon;
drop policy if exists "signed in can read" on public.campaign_members;
drop policy if exists "admin adds"         on public.campaign_members;
drop policy if exists "admin removes"      on public.campaign_members;
create policy "signed in can read" on public.campaign_members for select to authenticated using (true);
create policy "admin adds"         on public.campaign_members for insert to authenticated with check (public.is_admin());
create policy "admin removes"      on public.campaign_members for delete to authenticated using (public.is_admin());

create or replace function public.is_member(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.campaign_members where campaign_id = c and user_id = auth.uid())
$$;

-- ---------- which campaign a character is in ----------
alter table public.characters add column if not exists campaign_id uuid references public.campaigns(id) on delete set null;
grant update (name, summary, data, campaign_id) on public.characters to authenticated;

create or replace function public.characters_campaign_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.campaign_id is not null and not public.is_admin()
     and not exists (select 1 from public.campaign_members where campaign_id = new.campaign_id and user_id = new.owner_id) then
    raise exception 'You''re not a player in that campaign';
  end if;
  return new;
end $$;
drop trigger if exists characters_campaign on public.characters;
create trigger characters_campaign before insert or update of campaign_id on public.characters
  for each row execute function public.characters_campaign_check();

-- ---------- party money ----------
-- One ledger for every account: character_id null = the campaign's shared party account,
-- otherwise that character's purse. Amounts are in copper (100 cp = 1 sp, 100 sp = 1 gp, 100 gp = 1 pp).
create table if not exists public.money_tx (
  id           uuid primary key default gen_random_uuid(),
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid references public.characters(id) on delete cascade,
  amount_cp    bigint not null check (amount_cp <> 0),
  kind         text not null check (kind in ('deposit', 'withdrawal', 'gift', 'spend', 'adjust')),
  reason       text check (reason is null or length(reason) <= 200),
  game_date    text check (game_date is null or length(game_date) <= 60),
  request_id   uuid,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists money_tx_account_idx on public.money_tx(campaign_id, character_id);

create table if not exists public.money_requests (
  id           uuid primary key default gen_random_uuid(),
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  amount_cp    bigint not null check (amount_cp > 0),
  reason       text check (reason is null or length(reason) <= 200),
  game_date    text check (game_date is null or length(game_date) <= 60),
  requested_by uuid references public.profiles(id) on delete set null,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'cancelled')),
  resolved_by  uuid references public.profiles(id) on delete set null,
  resolved_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists money_requests_campaign_idx on public.money_requests(campaign_id, status);

create table if not exists public.money_votes (
  request_id uuid not null references public.money_requests(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  voted_at   timestamptz not null default now(),
  primary key (request_id, user_id)
);

alter table public.money_tx       enable row level security;
alter table public.money_requests enable row level security;
alter table public.money_votes    enable row level security;
revoke all on public.money_tx, public.money_requests, public.money_votes from anon, authenticated;
grant select on public.money_tx, public.money_requests, public.money_votes to authenticated;
drop policy if exists "who can see" on public.money_tx;
drop policy if exists "who can see" on public.money_requests;
drop policy if exists "who can see" on public.money_votes;
-- the party account and its requests: the campaign's players; a purse: its owner; everything: the admin
create policy "who can see" on public.money_tx for select to authenticated using (
  public.is_admin()
  or (character_id is null and public.is_member(campaign_id))
  or exists (select 1 from public.characters ch where ch.id = character_id and ch.owner_id = auth.uid()));
create policy "who can see" on public.money_requests for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "who can see" on public.money_votes for select to authenticated using (
  public.is_admin() or exists (select 1 from public.money_requests r where r.id = request_id and public.is_member(r.campaign_id)));

-- internal helpers (not callable from the site)
create or replace function public._money_balance(c uuid, ch uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount_cp), 0)::bigint from public.money_tx where campaign_id = c and character_id is not distinct from ch
$$;
create or replace function public._money_lock(c uuid) returns void
language sql security definer set search_path = public as $$ select pg_advisory_xact_lock(hashtextextended(c::text, 0)) $$;
create or replace function public._money_member(c uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not (public.is_member(c) or public.is_admin()) then raise exception 'You''re not a player in this campaign'; end if;
end $$;
create or replace function public._money_own(c uuid, ch uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.characters where id = ch and campaign_id = c and (owner_id = auth.uid() or public.is_admin())) then
    raise exception 'That character isn''t yours, or isn''t in this campaign';
  end if;
end $$;
create or replace function public._money_fmt(cp bigint) returns text
language sql immutable as $$
  select coalesce(nullif(concat_ws(' ',
    case when cp / 1000000 > 0 then (cp / 1000000) || ' pp' end,
    case when cp % 1000000 / 10000 > 0 then (cp % 1000000 / 10000) || ' gp' end,
    case when cp % 10000 / 100 > 0 then (cp % 10000 / 100) || ' sp' end,
    case when cp % 100 > 0 then (cp % 100) || ' cp' end), ''), '0 cp')
$$;
create or replace function public._money_pay(r public.money_requests) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason, game_date, request_id)
  values (r.campaign_id, null, -r.amount_cp, 'withdrawal', r.reason, r.game_date, r.id),
         (r.campaign_id, r.character_id, r.amount_cp, 'withdrawal', r.reason, r.game_date, r.id);
  update public.money_requests set status = 'approved', resolved_by = auth.uid(), resolved_at = now() where id = r.id;
end $$;
revoke all on function public._money_balance(uuid, uuid), public._money_lock(uuid), public._money_member(uuid),
  public._money_own(uuid, uuid), public._money_pay(public.money_requests) from public, anon, authenticated;

-- put coin from a character's purse into the party account
create or replace function public.money_deposit(c uuid, ch uuid, amount bigint, reason text default null, game_date text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._money_member(c); perform public._money_own(c, ch);
  if coalesce(amount, 0) <= 0 then raise exception 'Enter an amount'; end if;
  perform public._money_lock(c);
  if public._money_balance(c, ch) < amount then raise exception 'Not enough in this purse (it has %)', public._money_fmt(public._money_balance(c, ch)); end if;
  insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason, game_date)
  values (c, ch, -amount, 'deposit', reason, game_date), (c, null, amount, 'deposit', reason, game_date);
end $$;

-- ask to take coin from the party account into a character's purse; asking counts as the first approval
create or replace function public.money_request(c uuid, ch uuid, amount bigint, reason text default null, game_date text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid; bal bigint;
begin
  perform public._money_member(c); perform public._money_own(c, ch);
  if coalesce(amount, 0) <= 0 then raise exception 'Enter an amount'; end if;
  bal := public._money_balance(c, null);
  if bal < amount then raise exception 'The party account only has %', public._money_fmt(bal); end if;
  insert into public.money_requests (campaign_id, character_id, amount_cp, reason, game_date, requested_by)
  values (c, ch, amount, reason, game_date, auth.uid()) returning id into rid;
  insert into public.money_votes (request_id, user_id) values (rid, auth.uid());
  if public.is_admin() then perform public.money_approve(rid); end if;   -- the DM's own requests go straight through
  return rid;
end $$;

-- approve a request: a second player's approval pays it out; the admin's approval pays it out at once.
-- Returns 'approved', 'waiting' (needs another player) or 'short' (approved, but the party account can't cover it yet)
create or replace function public.money_approve(rid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare r public.money_requests; votes int;
begin
  select * into r from public.money_requests where id = rid for update;
  if not found then raise exception 'That request no longer exists'; end if;
  perform public._money_member(r.campaign_id);
  if r.status <> 'pending' then raise exception 'That request is already %', r.status; end if;
  insert into public.money_votes (request_id, user_id) values (rid, auth.uid()) on conflict do nothing;
  select count(*) into votes from public.money_votes v
   where v.request_id = rid and exists (select 1 from public.campaign_members m where m.campaign_id = r.campaign_id and m.user_id = v.user_id);
  if not public.is_admin() and votes < 2 then return 'waiting'; end if;
  if not exists (select 1 from public.characters where id = r.character_id and campaign_id = r.campaign_id) then
    update public.money_requests set status = 'cancelled', resolved_by = auth.uid(), resolved_at = now() where id = rid;
    raise exception 'That character has left the campaign, so the request was cancelled';
  end if;
  perform public._money_lock(r.campaign_id);
  if public._money_balance(r.campaign_id, null) < r.amount_cp then return 'short'; end if;
  perform public._money_pay(r);
  return 'approved';
end $$;

-- withdraw a request (whoever asked), or turn it down (the admin)
create or replace function public.money_cancel(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.money_requests;
begin
  select * into r from public.money_requests where id = rid for update;
  if not found then raise exception 'That request no longer exists'; end if;
  if not (r.requested_by = auth.uid() or public.is_admin()) then raise exception 'Only the player who asked, or the DM, can cancel this'; end if;
  if r.status <> 'pending' then raise exception 'That request is already %', r.status; end if;
  update public.money_requests set status = 'cancelled', resolved_by = auth.uid(), resolved_at = now() where id = rid;
end $$;

-- hand coin from one character's purse to another character in the same campaign
create or replace function public.money_give(c uuid, from_ch uuid, to_ch uuid, amount bigint, reason text default null, game_date text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._money_member(c); perform public._money_own(c, from_ch);
  if from_ch = to_ch then raise exception 'Choose another character'; end if;
  if not exists (select 1 from public.characters where id = to_ch and campaign_id = c) then raise exception 'That character isn''t in this campaign'; end if;
  if coalesce(amount, 0) <= 0 then raise exception 'Enter an amount'; end if;
  perform public._money_lock(c);
  if public._money_balance(c, from_ch) < amount then raise exception 'Not enough in this purse (it has %)', public._money_fmt(public._money_balance(c, from_ch)); end if;
  insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason, game_date)
  values (c, from_ch, -amount, 'gift', reason, game_date), (c, to_ch, amount, 'gift', reason, game_date);
end $$;

-- spend coin from a character's purse (shops, inns, bribes…)
create or replace function public.money_spend(c uuid, ch uuid, amount bigint, reason text default null, game_date text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._money_member(c); perform public._money_own(c, ch);
  if coalesce(amount, 0) <= 0 then raise exception 'Enter an amount'; end if;
  perform public._money_lock(c);
  if public._money_balance(c, ch) < amount then raise exception 'Not enough in this purse (it has %)', public._money_fmt(public._money_balance(c, ch)); end if;
  insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason, game_date) values (c, ch, -amount, 'spend', reason, game_date);
end $$;

-- the DM adds or removes coin (loot, rewards, fines, fees); ch null = the party account
create or replace function public.money_adjust(c uuid, ch uuid, amount bigint, reason text default null, game_date text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the DM can add or remove coin'; end if;
  if coalesce(amount, 0) = 0 then raise exception 'Enter an amount'; end if;
  if ch is not null and not exists (select 1 from public.characters where id = ch and campaign_id = c) then raise exception 'That character isn''t in this campaign'; end if;
  perform public._money_lock(c);
  if public._money_balance(c, ch) + amount < 0 then raise exception 'That would leave the account below zero (it has %)', public._money_fmt(public._money_balance(c, ch)); end if;
  insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason, game_date) values (c, ch, amount, 'adjust', reason, game_date);
end $$;

revoke all on function public.money_deposit(uuid, uuid, bigint, text, text), public.money_request(uuid, uuid, bigint, text, text),
  public.money_approve(uuid), public.money_cancel(uuid), public.money_give(uuid, uuid, uuid, bigint, text, text),
  public.money_spend(uuid, uuid, bigint, text, text), public.money_adjust(uuid, uuid, bigint, text, text) from public, anon;
grant execute on function public.money_deposit(uuid, uuid, bigint, text, text), public.money_request(uuid, uuid, bigint, text, text),
  public.money_approve(uuid), public.money_cancel(uuid), public.money_give(uuid, uuid, uuid, bigint, text, text),
  public.money_spend(uuid, uuid, bigint, text, text), public.money_adjust(uuid, uuid, bigint, text, text) to authenticated;

-- ---------- portraits ----------
-- A square picture per character, kept in the private "portraits" storage bucket under <character id>/<file>.
-- The owner and the DM set it; the owner, the DM and the character's campaign can see it.
create or replace function public.portrait_can_see(ch text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.characters c where c.id::text = ch
    and (c.owner_id = auth.uid() or (c.campaign_id is not null and public.is_member(c.campaign_id))))
$$;
create or replace function public.portrait_can_set(ch text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.characters c where c.id::text = ch and c.owner_id = auth.uid())
$$;
revoke all on function public.portrait_can_see(text) from public, anon;
revoke all on function public.portrait_can_set(text) from public, anon;
grant execute on function public.portrait_can_see(text) to authenticated;
grant execute on function public.portrait_can_set(text) to authenticated;

create table if not exists public.portraits (
  character_id uuid primary key references public.characters(id) on delete cascade,
  path         text not null check (path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$'),
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  check (split_part(path, '/', 1) = character_id::text)
);
alter table public.portraits enable row level security;
revoke all on public.portraits from anon;
drop policy if exists "portraits: who can see" on public.portraits;
drop policy if exists "portraits: owner or DM adds" on public.portraits;
drop policy if exists "portraits: owner or DM changes" on public.portraits;
drop policy if exists "portraits: owner or DM removes" on public.portraits;
create policy "portraits: who can see" on public.portraits for select to authenticated using (public.portrait_can_see(character_id::text));
create policy "portraits: owner or DM adds" on public.portraits for insert to authenticated with check (public.portrait_can_set(character_id::text));
create policy "portraits: owner or DM changes" on public.portraits for update to authenticated using (public.portrait_can_set(character_id::text)) with check (public.portrait_can_set(character_id::text));
create policy "portraits: owner or DM removes" on public.portraits for delete to authenticated using (public.portrait_can_set(character_id::text));
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('portraits', 'portraits', false, 1048576, array['image/webp', 'image/jpeg', 'image/png'])
      on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists "portraits: who can see" on storage.objects';
    execute 'drop policy if exists "portraits: owner or DM uploads" on storage.objects';
    execute 'drop policy if exists "portraits: owner or DM changes" on storage.objects';
    execute 'drop policy if exists "portraits: owner or DM deletes" on storage.objects';
    execute $p$create policy "portraits: who can see" on storage.objects for select to authenticated using (
      bucket_id = 'portraits' and public.portrait_can_see(split_part(storage.objects.name, '/', 1)))$p$;
    execute $p$create policy "portraits: owner or DM uploads" on storage.objects for insert to authenticated with check (
      bucket_id = 'portraits' and public.portrait_can_set(split_part(storage.objects.name, '/', 1)))$p$;
    execute $p$create policy "portraits: owner or DM changes" on storage.objects for update to authenticated using (
      bucket_id = 'portraits' and public.portrait_can_set(split_part(storage.objects.name, '/', 1)))$p$;
    execute $p$create policy "portraits: owner or DM deletes" on storage.objects for delete to authenticated using (
      bucket_id = 'portraits' and public.portrait_can_set(split_part(storage.objects.name, '/', 1)))$p$;
  end if;
end $$;

-- the characters in a campaign, for choosing who to give coin to, the battle map, the table screen and the Party page.
-- What the rest of the party may know without opening a character: its name, its class pin, its portrait, and its
-- party summary (card: race, level, classes, languages and soft skills, written by the builder when it's saved).
-- Nothing else from the character leaves it. Dropped first: its columns changed.
drop function if exists public.campaign_characters(uuid);
create or replace function public.campaign_characters(c uuid) returns table (id uuid, name text, owner_id uuid, pin jsonb, portrait text, card jsonb)
language sql stable security definer set search_path = public as $$
  select ch.id, ch.name, ch.owner_id,
    case when jsonb_typeof(ch.data->'pin') = 'array' then ch.data->'pin'->0 else null end,
    p.path,
    case when jsonb_typeof(ch.data->'card') = 'object' then ch.data->'card' else null end
  from public.characters ch left join public.portraits p on p.character_id = ch.id
  where ch.campaign_id = c and (public.is_member(c) or public.is_admin()) order by ch.name
$$;
revoke all on function public.campaign_characters(uuid) from public, anon;
grant execute on function public.campaign_characters(uuid) to authenticated;

-- =====================================================================
--  Live character sheets (HP, temporary HP, statuses, trackers at the table)
--  One row per character. The owner and the DM can change it, and only through
--  play_change(), so damage from the DM and healing from the player never overwrite
--  each other. Players in the same campaign can see each other's.
-- =====================================================================
create table if not exists public.character_play (
  character_id uuid primary key references public.characters(id) on delete cascade,
  data         jsonb not null default '{}'::jsonb,
  updated_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  updated_at   timestamptz not null default now()
);
alter table public.character_play enable row level security;
revoke all on public.character_play from anon, authenticated;
grant select on public.character_play to authenticated;
-- (a function, so it can look at the character even when the reader can't open its sheet)
create or replace function public.play_visible(ch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.characters c where c.id = ch
    and (c.owner_id = auth.uid() or (c.campaign_id is not null and public.is_member(c.campaign_id))))
$$;
drop policy if exists "who can see" on public.character_play;
create policy "who can see" on public.character_play for select to authenticated using (public.play_visible(character_id));

-- change a character's live state: hp_delta is damage (negative, taken from temporary HP first) or
-- healing (positive, up to max HP); patch replaces whole top-level keys (statuses, trackers, temp, max, notes…)
create or replace function public.play_change(ch uuid, hp_delta int default 0, patch jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb; hp int; mx int; tmp int; dmg int; t int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from public.characters where id = ch and (owner_id = auth.uid() or public.is_admin())) then
    raise exception 'Only the character''s player, or the DM, can change this';
  end if;
  if patch is null or jsonb_typeof(patch) <> 'object' then patch := '{}'::jsonb; end if;
  if length(patch::text) > 20000 then raise exception 'That''s too much to save at once'; end if;
  insert into public.character_play (character_id) values (ch) on conflict do nothing;
  select data into d from public.character_play where character_id = ch for update;
  -- dropping (or changing) concentration ends the summons of the spell it was on
  if patch ? 'conc' and jsonb_typeof(d->'conc') = 'object' and coalesce(patch->'conc'->>'name', '') is distinct from (d->'conc'->>'name')
     and to_regclass('public.companions') is not null then
    execute 'delete from public.companions where character_id = $1 and temp and (data->>''conc'') = ''true'' and lower(data->>''spell'') = lower($2)'
      using ch, d->'conc'->>'name';
  end if;
  d := d || (patch - 'hp');
  if patch ? 'hp' then d := d || jsonb_build_object('hp', greatest(0, (patch->>'hp')::int)); end if;
  if coalesce(hp_delta, 0) <> 0 then
    mx  := coalesce((d->>'max')::int, 0);
    hp  := coalesce((d->>'hp')::int, mx);
    tmp := greatest(0, coalesce((d->>'temp')::int, 0));
    if hp_delta < 0 then
      dmg := -hp_delta; t := least(tmp, dmg); tmp := tmp - t; dmg := dmg - t;
      hp := greatest(0, hp - dmg);
      -- concentrating: the hit asks for a WIS check (at disadvantage for a hit of half max HP or more)
      if jsonb_typeof(d->'conc') = 'object' then
        d := d || jsonb_build_object('concCheck', jsonb_build_object('dmg', -hp_delta, 'half', mx > 0 and -hp_delta * 2 >= mx, 'at', now()));
      end if;
    else
      hp := case when mx > 0 then least(mx, hp + hp_delta) else hp + hp_delta end;
    end if;
    d := d || jsonb_build_object('hp', hp, 'temp', tmp);
  end if;
  update public.character_play set data = d, updated_by = auth.uid(), updated_at = now() where character_id = ch;
  return d;
end $$;
revoke all on function public.play_change(uuid, int, jsonb) from public, anon;
grant execute on function public.play_change(uuid, int, jsonb) to authenticated;

-- live updates for the combat tracker and the play view (Supabase Realtime), where it's available
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'character_play') then
    execute 'alter publication supabase_realtime add table public.character_play';
  end if;
end $$;

-- =====================================================================
--  The atlas: places, factions, people, creatures, items and lore the party uncovers
--  The DM writes every entry; players only ever receive entries the DM has revealed.
--  The DM's private notes live in a separate table only the DM can read.
-- =====================================================================
create table if not exists public.atlas (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null default 'place' check (kind in ('place', 'faction', 'person', 'creature', 'item', 'lore')),
  name        text not null check (length(trim(name)) between 1 and 120),
  region      text check (region is null or length(region) <= 80),
  summary     text not null default '' check (length(summary) <= 20000),
  image_url   text check (image_url is null or (length(image_url) <= 500 and image_url ~* '^https://')),
  revealed    boolean not null default false,
  revealed_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create table if not exists public.atlas_dm (
  id    uuid primary key references public.atlas(id) on delete cascade,
  notes text not null default '' check (length(notes) <= 20000)
);
drop trigger if exists atlas_touch on public.atlas;
create trigger atlas_touch before update on public.atlas for each row execute function public.touch_updated_at();
create or replace function public.atlas_reveal_time() returns trigger
language plpgsql as $$ begin
  if new.revealed and (tg_op = 'INSERT' or not old.revealed) then new.revealed_at = now(); end if;
  return new;
end $$;
drop trigger if exists atlas_reveal on public.atlas;
create trigger atlas_reveal before insert or update of revealed on public.atlas for each row execute function public.atlas_reveal_time();

alter table public.atlas    enable row level security;
alter table public.atlas_dm enable row level security;
revoke all on public.atlas, public.atlas_dm from anon;
do $$ declare p record; begin
  for p in select policyname, tablename from pg_policies where schemaname = 'public' and tablename in ('atlas', 'atlas_dm')
  loop execute format('drop policy %I on public.%I', p.policyname, p.tablename); end loop;
end $$;
create policy "revealed, or the DM" on public.atlas for select to authenticated using (revealed or public.is_admin());
create policy "DM adds"     on public.atlas for insert to authenticated with check (public.is_admin());
create policy "DM edits"    on public.atlas for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "DM deletes"  on public.atlas for delete to authenticated using (public.is_admin());
create policy "DM only"     on public.atlas_dm for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- pins on an atlas entry's picture (a map). Players see a pin only when the map and the entry it
-- points to are both revealed: the atlas rules above already hide unrevealed entries from them.
create table if not exists public.atlas_pins (
  id         uuid primary key default gen_random_uuid(),
  map_id     uuid not null references public.atlas(id) on delete cascade,
  entry_id   uuid not null references public.atlas(id) on delete cascade,
  x          real not null check (x >= 0 and x <= 100),
  y          real not null check (y >= 0 and y <= 100),
  created_at timestamptz not null default now(),
  check (map_id <> entry_id)
);
alter table public.atlas_pins enable row level security;
revoke all on public.atlas_pins from anon;
drop policy if exists "both revealed, or the DM" on public.atlas_pins;
drop policy if exists "DM only" on public.atlas_pins;
create policy "both revealed, or the DM" on public.atlas_pins for select to authenticated using (
  public.is_admin() or (exists (select 1 from public.atlas a where a.id = map_id and a.revealed)
                        and exists (select 1 from public.atlas a where a.id = entry_id and a.revealed)));
create policy "DM only" on public.atlas_pins for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- =====================================================================
--  The DM's planning space: the session screen (planned encounters, reveal queue, loot, notes),
--  one row per campaign. Only the DM can read or write it.
-- =====================================================================
create table if not exists public.dm_store (
  key        text primary key check (length(key) between 1 and 80),
  data       jsonb not null default '{}'::jsonb check (length(data::text) <= 500000),
  updated_at timestamptz not null default now()
);
drop trigger if exists dm_store_touch on public.dm_store;
create trigger dm_store_touch before update on public.dm_store for each row execute function public.touch_updated_at();
alter table public.dm_store enable row level security;
revoke all on public.dm_store from anon;
drop policy if exists "DM only" on public.dm_store;
create policy "DM only" on public.dm_store for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- per-campaign rules the DM sets on the session screen (for now: how players roll stats)
alter table public.campaigns add column if not exists settings jsonb not null default '{}'::jsonb;

-- =====================================================================
--  Atlas pictures, uploaded straight to Supabase Storage (bucket "atlas", private).
--  Files sit under the entry's id ("<entry id>/<file>"). Players can load a picture only when its
--  entry is revealed (the atlas rules above decide that); only the DM can upload or delete.
-- =====================================================================
alter table public.atlas add column if not exists image_path text
  check (image_path is null or image_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$');

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('atlas', 'atlas', false, 8388608, array['image/webp', 'image/jpeg', 'image/png', 'image/gif'])
      on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists "atlas pictures: revealed entries" on storage.objects';
    execute 'drop policy if exists "atlas pictures: DM uploads" on storage.objects';
    execute 'drop policy if exists "atlas pictures: DM changes" on storage.objects';
    execute 'drop policy if exists "atlas pictures: DM deletes" on storage.objects';
    execute $p$create policy "atlas pictures: revealed entries" on storage.objects for select to authenticated using (
      bucket_id = 'atlas' and (public.is_admin() or exists (
        select 1 from public.atlas a where a.id::text = split_part(storage.objects.name, '/', 1) and a.revealed)))$p$;
    execute $p$create policy "atlas pictures: DM uploads" on storage.objects for insert to authenticated with check (bucket_id = 'atlas' and public.is_admin())$p$;
    execute $p$create policy "atlas pictures: DM changes" on storage.objects for update to authenticated using (bucket_id = 'atlas' and public.is_admin())$p$;
    execute $p$create policy "atlas pictures: DM deletes" on storage.objects for delete to authenticated using (bucket_id = 'atlas' and public.is_admin())$p$;
  end if;
end $$;

-- =====================================================================
--  The table's dice log. Rolls are made on the server (roll_dice below), so nobody can type in a result,
--  and saved per campaign. Everyone in the campaign sees players' rolls; the DM's hidden rolls only the DM sees.
-- =====================================================================
create table if not exists public.rolls (
  id           bigint generated always as identity primary key,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid references public.characters(id) on delete set null,
  user_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  who          text not null check (length(who) <= 80),
  what         text not null check (length(what) <= 120),
  total        int not null,
  detail       jsonb not null default '{}'::jsonb,
  hidden       boolean not null default false,
  created_at   timestamptz not null default now()
);
create index if not exists rolls_campaign_time on public.rolls (campaign_id, created_at desc);
alter table public.rolls enable row level security;
revoke all on public.rolls from anon;
revoke insert, update on public.rolls from authenticated;
grant select, delete on public.rolls to authenticated;
drop policy if exists "the table sees its rolls" on public.rolls;
drop policy if exists "DM clears rolls" on public.rolls;
-- a secret roll (hidden) reaches only the DM and whoever rolled it
create policy "the table sees its rolls" on public.rolls for select to authenticated
  using (public.is_admin() or user_id = auth.uid() or (not hidden and public.is_member(campaign_id)));
create policy "DM clears rolls" on public.rolls for delete to authenticated using (public.is_admin());

-- dice: up to six terms like 2d6, d20, +3, -1 (at most 50 dice of up to 1000 sides each).
-- A d20 check against a stat ("need") succeeds on a d20 of the stat or more after bonuses: a natural 1 fails,
-- a natural 20 succeeds. Advantage keeps the higher of two d20s, disadvantage the lower. Exhaustion 3 rolls 2d3
-- alongside (a 2 fails the roll); exhaustion 4 rolls 1d2 alongside (a 1 means death). Freeze halves the dice.
create or replace function public.roll_dice(c uuid, ch uuid default null, what text default 'Roll', dice text default 'd20',
  need int default null, mode text default 'normal', bonus int default 0, exh int default 0, halve boolean default false, secret boolean default false)
returns public.rolls language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); adm boolean := public.is_admin(); nm text; expr text; m text[];
  sign int; n int; sides int; terms jsonb := '[]'::jsonb; dice_total int := 0; flat int := 0; k int; r int; one jsonb;
  d1 int; d2 int; kept int; nat int; outcome text; side jsonb; row public.rolls; is_check boolean;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if not (adm or public.is_member(c)) then raise exception 'You are not in this campaign'; end if;
  if ch is not null and not exists (select 1 from characters x where x.id = ch and (x.owner_id = me or adm)) then raise exception 'That is not your character'; end if;
  expr := lower(regexp_replace(coalesce(dice, ''), '\s', '', 'g'));
  if expr !~ '^[+-]?([0-9]{0,2}d[0-9]{1,4}|[0-9]{1,4})([+-]([0-9]{0,2}d[0-9]{1,4}|[0-9]{1,4})){0,5}$' then raise exception 'Write dice like 2d6+3 or d20'; end if;
  what := left(coalesce(nullif(trim(what), ''), 'Roll'), 120);
  mode := case when mode in ('adv', 'dis') then mode else 'normal' end;
  is_check := expr = 'd20' and need is not null;
  if is_check then
    d1 := 1 + floor(random() * 20)::int; d2 := 1 + floor(random() * 20)::int;
    kept := case mode when 'adv' then greatest(d1, d2) when 'dis' then least(d1, d2) else d1 end;
    nat := kept;
    dice_total := kept + coalesce(bonus, 0);
    outcome := case when nat = 1 then 'fail' when nat = 20 then 'success' when dice_total >= need then 'success' else 'fail' end;
    terms := jsonb_build_array(jsonb_build_object('dice', 'd20', 'rolls', case when mode = 'normal' then jsonb_build_array(d1) else jsonb_build_array(d1, d2) end));
  else
    for m in select regexp_matches(expr, '([+-]?)([0-9]{0,2})d([0-9]{1,4})|([+-]?)([0-9]{1,4})', 'g') loop
      if m[3] is not null then
        sign := case when m[1] = '-' then -1 else 1 end; n := greatest(1, coalesce(nullif(m[2], '')::int, 1)); sides := m[3]::int;
        if n > 50 or sides < 2 or sides > 1000 then raise exception 'Up to 50 dice of 2 to 1000 sides'; end if;
        one := '[]'::jsonb;
        for k in 1..n loop r := 1 + floor(random() * sides)::int; one := one || to_jsonb(r); dice_total := dice_total + sign * r; end loop;
        terms := terms || jsonb_build_object('dice', (case when sign < 0 then '-' else '' end) || n || 'd' || sides, 'rolls', one);
      else
        flat := flat + (case when m[4] = '-' then -1 else 1 end) * m[5]::int;
      end if;
    end loop;
    if halve then dice_total := floor(dice_total / 2.0)::int; end if;
    dice_total := dice_total + flat + coalesce(bonus, 0);
  end if;
  if exh = 3 then
    d1 := 1 + floor(random() * 3)::int; d2 := 1 + floor(random() * 3)::int;
    side := jsonb_build_object('exhaustion', 3, 'rolls', jsonb_build_array(d1, d2), 'fails', d1 + d2 = 2);
    if d1 + d2 = 2 then outcome := 'fail'; end if;
  elsif exh = 4 then
    d1 := 1 + floor(random() * 2)::int;
    side := jsonb_build_object('exhaustion', 4, 'rolls', jsonb_build_array(d1), 'death', d1 = 1);
    if d1 = 1 then outcome := 'death'; end if;
  end if;
  select coalesce((select x.name from characters x where x.id = ch), case when adm then 'DM' end, (select display_name from profiles where id = me), 'Someone') into nm;
  insert into rolls (campaign_id, character_id, user_id, who, what, total, detail, hidden)
  values (c, ch, me, left(nm, 80), what, dice_total,
    jsonb_strip_nulls(jsonb_build_object('dice', expr, 'terms', terms, 'flat', nullif(flat, 0), 'bonus', nullif(bonus, 0), 'mode', nullif(mode, 'normal'),
      'need', need, 'nat', nat, 'outcome', outcome, 'side', side, 'halved', case when halve and not is_check then true end)), secret)
  returning * into row;
  -- keep the log to the latest 500 rolls a campaign
  delete from rolls where campaign_id = c and id in (select id from rolls where campaign_id = c order by id desc offset 500);
  return row;
end $$;
revoke all on function public.roll_dice(uuid, uuid, text, text, int, text, int, int, boolean, boolean) from public, anon;
grant execute on function public.roll_dice(uuid, uuid, text, text, int, text, int, int, boolean, boolean) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'rolls') then
    alter publication supabase_realtime add table public.rolls;
  end if;
end $$;

-- =====================================================================
--  The party stash: things the party holds together (spoils, parts, loot). Anyone in the campaign can put
--  something in. Taking something out works like party money: asking counts as the first approval, a second
--  player's approval hands it over, and the DM's approval hands it over at once. What's handed over waits on the
--  character's live sheet ("inbox") until the player adds it to their inventory.
-- =====================================================================
create table if not exists public.stash (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 120),
  qty         int not null check (qty > 0 and qty <= 100000),
  notes       text check (notes is null or length(notes) <= 200),
  added_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists stash_campaign_idx on public.stash(campaign_id);
create table if not exists public.stash_log (
  id           bigint generated always as identity primary key,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  item         text not null,
  qty          int not null,
  character_id uuid references public.characters(id) on delete set null,
  reason       text check (reason is null or length(reason) <= 200),
  by_user      uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create table if not exists public.stash_requests (
  id           uuid primary key default gen_random_uuid(),
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  stash_id     uuid references public.stash(id) on delete set null,
  item         text not null,
  character_id uuid not null references public.characters(id) on delete cascade,
  qty          int not null check (qty > 0),
  requested_by uuid references public.profiles(id) on delete set null,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'cancelled')),
  resolved_by  uuid references public.profiles(id) on delete set null,
  resolved_at  timestamptz,
  created_at   timestamptz not null default now()
);
create table if not exists public.stash_votes (
  request_id uuid not null references public.stash_requests(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  voted_at   timestamptz not null default now(),
  primary key (request_id, user_id)
);
alter table public.stash enable row level security;
alter table public.stash_log enable row level security;
alter table public.stash_requests enable row level security;
alter table public.stash_votes enable row level security;
revoke all on public.stash, public.stash_log, public.stash_requests, public.stash_votes from anon, authenticated;
grant select on public.stash, public.stash_log, public.stash_requests, public.stash_votes to authenticated;
drop policy if exists "the party sees it" on public.stash;
drop policy if exists "the party sees it" on public.stash_log;
drop policy if exists "the party sees it" on public.stash_requests;
drop policy if exists "the party sees it" on public.stash_votes;
create policy "the party sees it" on public.stash for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "the party sees it" on public.stash_log for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "the party sees it" on public.stash_requests for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "the party sees it" on public.stash_votes for select to authenticated using (
  public.is_admin() or exists (select 1 from public.stash_requests r where r.id = request_id and public.is_member(r.campaign_id)));

-- put something in (merges with an item of the same name and notes)
create or replace function public.stash_add(c uuid, item text, qty int default 1, notes text default null, reason text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid; nm text := left(trim(coalesce(item, '')), 120); nt text := nullif(left(trim(coalesce(notes, '')), 200), '');
begin
  perform public._money_member(c);
  if nm = '' then raise exception 'Name the item'; end if;
  if coalesce(stash_add.qty, 0) <= 0 or stash_add.qty > 100000 then raise exception 'Enter how many'; end if;
  perform public._money_lock(c);
  select x.id into sid from stash x where x.campaign_id = c and lower(x.name) = lower(nm) and coalesce(x.notes, '') = coalesce(nt, '') limit 1;
  if sid is null then insert into stash (campaign_id, name, qty, notes) values (c, nm, stash_add.qty, nt) returning id into sid;
  else update stash x set qty = x.qty + stash_add.qty, updated_at = now() where x.id = sid; end if;
  insert into stash_log (campaign_id, item, qty, reason) values (c, nm, stash_add.qty, nullif(left(coalesce(stash_add.reason, ''), 200), ''));
  return sid;
end $$;

-- hand an approved request over: out of the stash, into the character's inbox on their live sheet
create or replace function public._stash_give(r public.stash_requests) returns text
language plpgsql security definer set search_path = public as $$
declare s public.stash;
begin
  select * into s from stash where id = r.stash_id for update;
  if not found or s.qty < r.qty then return 'short'; end if;
  if s.qty = r.qty then delete from stash where id = s.id; else update stash set qty = qty - r.qty, updated_at = now() where id = s.id; end if;
  insert into stash_log (campaign_id, item, qty, character_id, reason) values (r.campaign_id, r.item, -r.qty, r.character_id, 'Taken out');
  insert into character_play (character_id, data, updated_by, updated_at) values (r.character_id, '{}'::jsonb, auth.uid(), now()) on conflict (character_id) do nothing;
  update character_play set data = jsonb_set(data, '{inbox}', coalesce(data->'inbox', '[]'::jsonb)
      || jsonb_build_array(jsonb_build_object('name', r.item, 'qty', r.qty, 'notes', coalesce(s.notes, ''), 'from', 'the party stash', 'at', now()))),
    updated_by = auth.uid(), updated_at = now() where character_id = r.character_id;
  update stash_requests set status = 'approved', resolved_by = auth.uid(), resolved_at = now() where id = r.id;
  return 'approved';
end $$;
revoke all on function public._stash_give(public.stash_requests) from public, anon, authenticated;

create or replace function public.stash_approve(rid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare r public.stash_requests; votes int;
begin
  select * into r from stash_requests where id = rid for update;
  if not found then raise exception 'That request no longer exists'; end if;
  perform public._money_member(r.campaign_id);
  if r.status <> 'pending' then raise exception 'That request is already %', r.status; end if;
  insert into stash_votes (request_id, user_id) values (rid, auth.uid()) on conflict do nothing;
  select count(*) into votes from stash_votes v
   where v.request_id = rid and exists (select 1 from campaign_members m where m.campaign_id = r.campaign_id and m.user_id = v.user_id);
  if not public.is_admin() and votes < 2 then return 'waiting'; end if;
  if not exists (select 1 from characters where id = r.character_id and campaign_id = r.campaign_id) then
    update stash_requests set status = 'cancelled', resolved_by = auth.uid(), resolved_at = now() where id = rid;
    raise exception 'That character has left the campaign, so the request was cancelled';
  end if;
  perform public._money_lock(r.campaign_id);
  return public._stash_give(r);
end $$;

create or replace function public.stash_request(s uuid, ch uuid, qty int default 1) returns uuid
language plpgsql security definer set search_path = public as $$
declare it public.stash; rid uuid;
begin
  select * into it from stash where id = s;
  if not found then raise exception 'That item isn''t in the stash any more'; end if;
  perform public._money_member(it.campaign_id); perform public._money_own(it.campaign_id, ch);
  if coalesce(stash_request.qty, 0) <= 0 then raise exception 'Enter how many'; end if;
  if stash_request.qty > it.qty then raise exception 'The stash only has %', it.qty; end if;
  insert into stash_requests (campaign_id, stash_id, item, character_id, qty, requested_by) values (it.campaign_id, s, it.name, ch, stash_request.qty, auth.uid()) returning id into rid;
  insert into stash_votes (request_id, user_id) values (rid, auth.uid());
  if public.is_admin() then perform public.stash_approve(rid); end if;
  return rid;
end $$;

create or replace function public.stash_cancel(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.stash_requests;
begin
  select * into r from stash_requests where id = rid for update;
  if not found then raise exception 'That request no longer exists'; end if;
  if not (r.requested_by = auth.uid() or public.is_admin()) then raise exception 'Only the player who asked, or the DM, can cancel this'; end if;
  if r.status <> 'pending' then raise exception 'That request is already %', r.status; end if;
  update stash_requests set status = 'cancelled', resolved_by = auth.uid(), resolved_at = now() where id = rid;
end $$;

-- the DM takes something out without a request (used up, lost, sold)
create or replace function public.stash_remove(s uuid, qty int, reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare it public.stash;
begin
  if not public.is_admin() then raise exception 'Only the DM can do that'; end if;
  select * into it from stash where id = s for update;
  if not found then raise exception 'That item isn''t in the stash any more'; end if;
  if coalesce(stash_remove.qty, 0) <= 0 or stash_remove.qty > it.qty then raise exception 'Enter how many (up to %)', it.qty; end if;
  if stash_remove.qty = it.qty then delete from stash x where x.id = s; else update stash x set qty = it.qty - stash_remove.qty, updated_at = now() where x.id = s; end if;
  insert into stash_log (campaign_id, item, qty, reason) values (it.campaign_id, it.name, -stash_remove.qty, coalesce(nullif(left(coalesce(stash_remove.reason, ''), 200), ''), 'Removed by the DM'));
end $$;

revoke all on function public.stash_add(uuid, text, int, text, text), public.stash_approve(uuid), public.stash_request(uuid, uuid, int),
  public.stash_cancel(uuid), public.stash_remove(uuid, int, text) from public, anon;
grant execute on function public.stash_add(uuid, text, int, text, text), public.stash_approve(uuid), public.stash_request(uuid, uuid, int),
  public.stash_cancel(uuid), public.stash_remove(uuid, int, text) to authenticated;

-- =====================================================================
--  What players see of a fight the DM is running: the turn order, whose turn it is, and how hurt everyone looks
--  (words for enemies, never their numbers). The DM's combat tracker writes it; the campaign's players read it.
-- =====================================================================
create table if not exists public.fight_view (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb check (length(data::text) <= 100000),
  updated_at  timestamptz not null default now()
);
alter table public.fight_view enable row level security;
revoke all on public.fight_view from anon;
drop policy if exists "the party follows it" on public.fight_view;
drop policy if exists "DM runs it" on public.fight_view;
create policy "the party follows it" on public.fight_view for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "DM runs it" on public.fight_view for all to authenticated using (public.is_admin()) with check (public.is_admin());
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'fight_view') then
    alter publication supabase_realtime add table public.fight_view;
  end if;
end $$;

-- =====================================================================
--  Shops. The DM opens a shop for a campaign, with stock and prices. Players buy straight from a character's purse;
--  what they buy waits on that character's sheet to add to their inventory. Selling to a shop is an offer the DM
--  accepts (the coin goes into the purse) or turns down (the item goes back to the sheet).
-- =====================================================================
alter table public.money_tx drop constraint if exists money_tx_kind_check;
alter table public.money_tx add constraint money_tx_kind_check check (kind in ('deposit', 'withdrawal', 'gift', 'spend', 'adjust', 'sale', 'reward', 'downtime'));

create table if not exists public.shops (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name        text not null check (length(name) between 1 and 80),
  place       text check (place is null or length(place) <= 80),
  blurb       text check (blurb is null or length(blurb) <= 1000),
  price_pct   int not null default 100 check (price_pct between 1 and 1000),
  sell_pct    int not null default 50 check (sell_pct between 0 and 100),
  open        boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create table if not exists public.shop_stock (
  id         uuid primary key default gen_random_uuid(),
  shop_id    uuid not null references public.shops(id) on delete cascade,
  ref        text check (ref is null or length(ref) <= 80),
  name       text not null check (length(name) between 1 and 120),
  quality    text not null default 'Normal' check (length(quality) <= 20),
  price_cp   bigint not null check (price_cp >= 0),
  qty        int check (qty is null or qty >= 0),
  notes      text check (notes is null or length(notes) <= 300),
  gear       jsonb check (gear is null or length(gear::text) <= 2000),
  created_at timestamptz not null default now()
);
create index if not exists shop_stock_shop_idx on public.shop_stock(shop_id);
-- a shop can belong to an Atlas faction: the party's standing with it sets its prices (shop_buy, shop_terms)
alter table public.shops add column if not exists faction_id uuid references public.atlas(id) on delete set null;
create table if not exists public.shop_log (
  id           bigserial primary key,
  shop_id      uuid references public.shops(id) on delete set null,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid references public.characters(id) on delete set null,
  kind         text not null check (kind in ('buy', 'sell')),
  item         text not null,
  qty          int not null,
  total_cp     bigint not null,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists shop_log_campaign_idx on public.shop_log(campaign_id, id desc);
create table if not exists public.shop_offers (
  id           uuid primary key default gen_random_uuid(),
  shop_id      uuid not null references public.shops(id) on delete cascade,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  item         jsonb not null check (length(item::text) <= 4000),
  qty          int not null check (qty > 0),
  ask_cp       bigint not null check (ask_cp >= 0),
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  offered_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  resolved_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists shop_offers_campaign_idx on public.shop_offers(campaign_id, status);
drop trigger if exists shops_touch on public.shops;
create trigger shops_touch before update on public.shops for each row execute function public.touch_updated_at();

alter table public.shops       enable row level security;
alter table public.shop_stock  enable row level security;
alter table public.shop_log    enable row level security;
alter table public.shop_offers enable row level security;
revoke all on public.shops, public.shop_stock, public.shop_log, public.shop_offers from anon;
revoke insert, update, delete on public.shop_log, public.shop_offers from authenticated;
drop policy if exists "open shops" on public.shops;
drop policy if exists "DM runs shops" on public.shops;
drop policy if exists "stock of open shops" on public.shop_stock;
drop policy if exists "DM stocks shops" on public.shop_stock;
drop policy if exists "the party sees it" on public.shop_log;
drop policy if exists "the party sees it" on public.shop_offers;
create policy "open shops" on public.shops for select to authenticated using (public.is_admin() or (open and public.is_member(campaign_id)));
create policy "DM runs shops" on public.shops for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "stock of open shops" on public.shop_stock for select to authenticated using (
  public.is_admin() or exists (select 1 from public.shops s where s.id = shop_id and s.open and public.is_member(s.campaign_id)));
create policy "DM stocks shops" on public.shop_stock for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "the party sees it" on public.shop_log for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "the party sees it" on public.shop_offers for select to authenticated using (public.is_admin() or public.is_member(campaign_id));

-- something arrives on a character's sheet (bought, or handed back), to add to their inventory
create or replace function public._sheet_inbox(ch uuid, thing jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into character_play (character_id, data, updated_by, updated_at) values (ch, '{}'::jsonb, auth.uid(), now()) on conflict (character_id) do nothing;
  update character_play set data = jsonb_set(data, '{inbox}', coalesce(data->'inbox', '[]'::jsonb) || jsonb_build_array(thing || jsonb_build_object('at', now()))),
    updated_by = auth.uid(), updated_at = now() where character_id = ch;
end $$;
revoke all on function public._sheet_inbox(uuid, jsonb) from public, anon, authenticated;

-- a shop that belongs to a faction (shops.faction_id, see "Between sessions" below) charges 5% less for each step of the
-- buyer's standing with it above 0 and 5% more for each step below, and won't trade at all at −4 or below
create or replace function public.shop_buy(st uuid, ch uuid, n int default 1) returns text
language plpgsql security definer set search_path = public as $$
declare k public.shop_stock; s public.shops; total bigint; sd int := 0; hg int := 0;
begin
  select * into k from shop_stock where id = st for update;
  if not found then raise exception 'That isn''t for sale any more'; end if;
  select * into s from shops where id = k.shop_id;
  perform public._money_member(s.campaign_id); perform public._money_own(s.campaign_id, ch);
  if not s.open and not public.is_admin() then raise exception 'This shop is closed'; end if;
  if coalesce(n, 0) < 1 or n > 999 then raise exception 'Choose how many'; end if;
  if k.qty is not null and k.qty < n then raise exception 'They only have % left', k.qty; end if;
  if s.faction_id is not null then sd := public._standing(s.campaign_id, s.faction_id, ch); end if;
  if sd <= -4 and not public.is_admin() then raise exception 'They won''t trade with you'; end if;
  -- haggling this week (shop_haggle, see "Markets" below) moves the price too
  if to_regclass('public.shop_haggle') is not null then hg := public._shop_haggled(s.id, ch); end if;
  total := round(k.price_cp * n * greatest(1, 100 - 5 * sd - hg) / 100.0)::bigint;
  perform public._money_lock(s.campaign_id);
  if total > 0 then
    if public._money_balance(s.campaign_id, ch) < total then raise exception 'Not enough in this purse (it has %)', public._money_fmt(public._money_balance(s.campaign_id, ch)); end if;
    insert into money_tx (campaign_id, character_id, amount_cp, kind, reason)
    values (s.campaign_id, ch, -total, 'spend', left(format('Bought %s%s at %s', case when n > 1 then n || ' × ' else '' end, k.name, s.name), 200));
  end if;
  if k.qty is not null then update shop_stock x set qty = k.qty - n where x.id = k.id; end if;
  insert into shop_log (shop_id, campaign_id, character_id, kind, item, qty, total_cp) values (s.id, s.campaign_id, ch, 'buy', k.name, n, total);
  perform public._sheet_inbox(ch, jsonb_strip_nulls(jsonb_build_object('name', k.name, 'qty', n, 'notes', coalesce(k.notes, ''), 'from', s.name,
    'ref', k.ref, 'q', nullif(k.quality, 'Normal'), 'g', k.gear)));
  return public._money_fmt(total);
end $$;

create or replace function public.shop_offer(sh uuid, ch uuid, item jsonb, n int, ask bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare s public.shops; rid uuid;
begin
  select * into s from shops where id = sh;
  if not found then raise exception 'That shop isn''t there any more'; end if;
  perform public._money_member(s.campaign_id); perform public._money_own(s.campaign_id, ch);
  if not s.open and not public.is_admin() then raise exception 'This shop is closed'; end if;
  if coalesce(n, 0) < 1 then raise exception 'Choose how many'; end if;
  if item is null or coalesce(item->>'name', '') = '' then raise exception 'Choose what to sell'; end if;
  insert into shop_offers (shop_id, campaign_id, character_id, item, qty, ask_cp) values (sh, s.campaign_id, ch, item, n, greatest(0, coalesce(ask, 0)))
  returning id into rid;
  return rid;
end $$;

create or replace function public.shop_offer_answer(oid uuid, accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare o public.shop_offers; s public.shops;
begin
  if not public.is_admin() then raise exception 'Only the DM can answer an offer'; end if;
  select * into o from shop_offers where id = oid for update;
  if not found or o.status <> 'pending' then raise exception 'That offer has already been answered'; end if;
  select * into s from shops where id = o.shop_id;
  if accept then
    perform public._money_lock(o.campaign_id);
    if o.ask_cp > 0 then
      insert into money_tx (campaign_id, character_id, amount_cp, kind, reason)
      values (o.campaign_id, o.character_id, o.ask_cp, 'sale', left(format('Sold %s%s to %s', case when o.qty > 1 then o.qty || ' × ' else '' end, o.item->>'name', coalesce(s.name, 'a shop')), 200));
    end if;
    insert into shop_log (shop_id, campaign_id, character_id, kind, item, qty, total_cp) values (o.shop_id, o.campaign_id, o.character_id, 'sell', o.item->>'name', o.qty, o.ask_cp);
  else
    perform public._sheet_inbox(o.character_id, o.item || jsonb_build_object('qty', o.qty, 'from', coalesce(s.name, 'the shop') || ' (not sold)'));
  end if;
  update shop_offers set status = case when accept then 'accepted' else 'declined' end, resolved_at = now() where id = oid;
end $$;

create or replace function public.shop_offer_cancel(oid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o public.shop_offers;
begin
  select * into o from shop_offers where id = oid for update;
  if not found or o.status <> 'pending' then raise exception 'That offer has already been answered'; end if;
  if not (public.is_admin() or o.offered_by = auth.uid()) then raise exception 'Only whoever made the offer can take it back'; end if;
  perform public._sheet_inbox(o.character_id, o.item || jsonb_build_object('qty', o.qty, 'from', 'your offer (taken back)'));
  update shop_offers set status = 'cancelled', resolved_at = now() where id = oid;
end $$;
revoke all on function public.shop_buy(uuid, uuid, int), public.shop_offer(uuid, uuid, jsonb, int, bigint), public.shop_offer_answer(uuid, boolean), public.shop_offer_cancel(uuid) from public, anon;
grant execute on function public.shop_buy(uuid, uuid, int), public.shop_offer(uuid, uuid, jsonb, int, bigint), public.shop_offer_answer(uuid, boolean), public.shop_offer_cancel(uuid) to authenticated;

-- =====================================================================
--  The guild's contract board. The DM posts contracts; the campaign's players see them and take one on.
--  When the DM marks one done, its reward goes into the party account.
-- =====================================================================
create table if not exists public.contracts (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  title       text not null check (length(title) between 1 and 120),
  client      text check (client is null or length(client) <= 80),
  tier        int check (tier is null or tier between 0 and 20),
  reward_cp   bigint not null default 0 check (reward_cp >= 0),
  details     text check (details is null or length(details) <= 3000),
  deadline    text check (deadline is null or length(deadline) <= 60),
  status      text not null default 'open' check (status in ('draft', 'open', 'taken', 'done', 'failed', 'withdrawn')),
  taken_by    uuid references public.profiles(id) on delete set null,
  taken_at    timestamptz,
  closed_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists contracts_campaign_idx on public.contracts(campaign_id, status);
drop trigger if exists contracts_touch on public.contracts;
create trigger contracts_touch before update on public.contracts for each row execute function public.touch_updated_at();
alter table public.contracts enable row level security;
revoke all on public.contracts from anon;
drop policy if exists "the party reads the board" on public.contracts;
drop policy if exists "DM posts contracts" on public.contracts;
-- a contract can belong to an Atlas faction and need a minimum standing with it (−5 to +5, see "Between sessions"
-- below) before players see it on the board. Closing one as done records the characters credited with it and who
-- led it (the Adventurers' Guild's promotion counts).
alter table public.contracts add column if not exists faction_id uuid references public.atlas(id) on delete set null;
alter table public.contracts add column if not exists min_standing int check (min_standing is null or min_standing between -5 and 5);
alter table public.contracts add column if not exists credited uuid[];
alter table public.contracts add column if not exists led_by uuid references public.characters(id) on delete set null;
-- whether the signed-in person may see a contract: the DM always; a player when it's posted in their campaign and the
-- party's standing with its faction (if any) is high enough. (A function, so the standing itself stays unread.)
create or replace function public.contract_shown(k uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare x public.contracts;
begin
  if public.is_admin() then return true; end if;
  select * into x from contracts where id = k;
  if not found or x.status in ('draft', 'withdrawn') or not public.is_member(x.campaign_id) then return false; end if;
  return x.faction_id is null or x.min_standing is null or public._standing(x.campaign_id, x.faction_id, null) >= x.min_standing;
end $$;
revoke all on function public.contract_shown(uuid) from public, anon;
grant execute on function public.contract_shown(uuid) to authenticated;
create policy "the party reads the board" on public.contracts for select to authenticated using (public.contract_shown(id));
create policy "DM posts contracts" on public.contracts for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.contract_take(k uuid, take boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare x public.contracts;
begin
  select * into x from contracts where id = k for update;
  if not found or x.status in ('draft', 'withdrawn') or not public.contract_shown(k) then raise exception 'That contract isn''t on the board'; end if;
  perform public._money_member(x.campaign_id);
  if take then
    if x.status <> 'open' then raise exception 'That contract has already been taken'; end if;
    update contracts set status = 'taken', taken_by = auth.uid(), taken_at = now() where id = k;
  else
    if x.status <> 'taken' then raise exception 'That contract isn''t taken'; end if;
    update contracts set status = 'open', taken_by = null, taken_at = null where id = k;
  end if;
end $$;

-- closing a contract as done also records who's credited with it (chars: the characters who went; everyone in the
-- campaign when not given) and who led it (leader; the guild's party leader when not given), for the guild's counts
drop function if exists public.contract_close(uuid, boolean, boolean);
create or replace function public.contract_close(k uuid, done boolean, pay boolean default true, chars uuid[] default null, leader uuid default null) returns text
language plpgsql security definer set search_path = public as $$
declare x public.contracts; who uuid[]; lead uuid;
begin
  if not public.is_admin() then raise exception 'Only the DM can close a contract'; end if;
  select * into x from contracts where id = k for update;
  if not found then raise exception 'That contract isn''t there any more'; end if;
  if x.status in ('done', 'failed') then raise exception 'That contract is already closed'; end if;
  if done then
    select coalesce(array_agg(c.id), '{}') into who from characters c where c.campaign_id = x.campaign_id and (chars is null or c.id = any(chars));
    select c.id into lead from characters c where c.campaign_id = x.campaign_id and c.id = leader;
    if lead is null and to_regclass('public.guild_members') is not null then
      select g.character_id into lead from guild_members g join characters c on c.id = g.character_id
       where c.campaign_id = x.campaign_id and g.leader limit 1;
    end if;
  end if;
  update contracts set status = case when done then 'done' else 'failed' end, closed_at = now(),
    credited = case when done then who else credited end, led_by = case when done then lead else led_by end where id = k;
  if done and pay and x.reward_cp > 0 then
    perform public._money_lock(x.campaign_id);
    insert into money_tx (campaign_id, character_id, amount_cp, kind, reason) values (x.campaign_id, null, x.reward_cp, 'reward', left('Contract: ' || x.title, 200));
    return public._money_fmt(x.reward_cp);
  end if;
  return '';
end $$;
revoke all on function public.contract_take(uuid, boolean), public.contract_close(uuid, boolean, boolean, uuid[], uuid) from public, anon;
grant execute on function public.contract_take(uuid, boolean), public.contract_close(uuid, boolean, boolean, uuid[], uuid) to authenticated;

-- =====================================================================
--  Handouts: a letter, a note or a picture the DM shows the campaign's players during a session.
--  Players only see one once it's shown; it pops up on their screens and stays in their notes.
-- =====================================================================
create table if not exists public.handouts (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  title       text not null check (length(title) between 1 and 120),
  body        text check (body is null or length(body) <= 5000),
  image_path  text check (image_path is null or image_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$'),
  image_url   text check (image_url is null or (length(image_url) <= 1000 and image_url ~* '^https://')),
  shown       boolean not null default false,
  shown_at    timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists handouts_campaign_idx on public.handouts(campaign_id, shown_at desc);
alter table public.handouts enable row level security;
revoke all on public.handouts from anon;
drop policy if exists "shown to the party" on public.handouts;
drop policy if exists "DM writes handouts" on public.handouts;
-- to_users: shown only to these players (null: everyone in the campaign)
alter table public.handouts add column if not exists to_users uuid[];
create policy "shown to the party" on public.handouts for select to authenticated using (public.is_admin() or (shown and public.is_member(campaign_id) and (to_users is null or auth.uid() = any(to_users))));
create policy "DM writes handouts" on public.handouts for all to authenticated using (public.is_admin()) with check (public.is_admin());
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('handouts', 'handouts', false, 8388608, array['image/webp', 'image/jpeg', 'image/png', 'image/gif'])
      on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists "handout pictures: shown to the party" on storage.objects';
    execute 'drop policy if exists "handout pictures: DM uploads" on storage.objects';
    execute 'drop policy if exists "handout pictures: DM changes" on storage.objects';
    execute 'drop policy if exists "handout pictures: DM deletes" on storage.objects';
    execute $p$create policy "handout pictures: shown to the party" on storage.objects for select to authenticated using (
      bucket_id = 'handouts' and (public.is_admin() or exists (
        select 1 from public.handouts h where h.id::text = split_part(storage.objects.name, '/', 1) and h.shown and public.is_member(h.campaign_id)
          and (h.to_users is null or auth.uid() = any(h.to_users)))))$p$;
    execute $p$create policy "handout pictures: DM uploads" on storage.objects for insert to authenticated with check (bucket_id = 'handouts' and public.is_admin())$p$;
    execute $p$create policy "handout pictures: DM changes" on storage.objects for update to authenticated using (bucket_id = 'handouts' and public.is_admin())$p$;
    execute $p$create policy "handout pictures: DM deletes" on storage.objects for delete to authenticated using (bucket_id = 'handouts' and public.is_admin())$p$;
  end if;
end $$;

-- =====================================================================
--  The next session: the DM offers some dates, players say yes, maybe or no to each, and the DM picks one.
--  And the table screen (a TV at the table): which map it shows, set by the DM.
-- =====================================================================
create table if not exists public.next_session (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  options     jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and length(options::text) <= 4000),
  chosen      text check (chosen is null or length(chosen) <= 20),
  note        text check (note is null or length(note) <= 300),
  updated_at  timestamptz not null default now()
);
create table if not exists public.next_session_votes (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  option_id   text not null check (length(option_id) <= 20),
  answer      text not null check (answer in ('yes', 'maybe', 'no')),
  updated_at  timestamptz not null default now(),
  primary key (campaign_id, user_id, option_id)
);
create table if not exists public.table_screen (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb check (length(data::text) <= 4000),
  updated_at  timestamptz not null default now()
);
alter table public.next_session       enable row level security;
alter table public.next_session_votes enable row level security;
alter table public.table_screen       enable row level security;
revoke all on public.next_session, public.next_session_votes, public.table_screen from anon;
drop policy if exists "the party sees it" on public.next_session;
drop policy if exists "DM sets it" on public.next_session;
drop policy if exists "the party sees votes" on public.next_session_votes;
drop policy if exists "players vote for themselves" on public.next_session_votes;
drop policy if exists "players change their vote" on public.next_session_votes;
drop policy if exists "players take back their vote" on public.next_session_votes;
drop policy if exists "the party sees it" on public.table_screen;
drop policy if exists "DM sets it" on public.table_screen;
create policy "the party sees it" on public.next_session for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "DM sets it" on public.next_session for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "the party sees votes" on public.next_session_votes for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "players vote for themselves" on public.next_session_votes for insert to authenticated with check (user_id = auth.uid() and (public.is_member(campaign_id) or public.is_admin()));
create policy "players change their vote" on public.next_session_votes for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and (public.is_member(campaign_id) or public.is_admin()));
create policy "players take back their vote" on public.next_session_votes for delete to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "the party sees it" on public.table_screen for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "DM sets it" on public.table_screen for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'handouts') then
      alter publication supabase_realtime add table public.handouts;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'table_screen') then
      alter publication supabase_realtime add table public.table_screen;
    end if;
  end if;
end $$;

-- =====================================================================
--  From the DM: feats, soft skill ranks, traits, Marks and anything else the DM gives a character.
--  Kept apart from the character itself: only the DM writes it, and the character's owner reads it,
--  so a player can't change or remove what they were given, and an open sheet can't overwrite it.
-- =====================================================================
create table if not exists public.character_grants (
  character_id uuid primary key references public.characters(id) on delete cascade,
  data         jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and length(data::text) <= 20000),
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid() references public.profiles(id) on delete set null
);
alter table public.character_grants enable row level security;
revoke all on public.character_grants from anon;
drop policy if exists "owner or DM reads" on public.character_grants;
drop policy if exists "DM gives" on public.character_grants;
create policy "owner or DM reads" on public.character_grants for select to authenticated using (
  public.is_admin() or exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid()));
create policy "DM gives" on public.character_grants for all to authenticated using (public.is_admin()) with check (public.is_admin());
-- room for custom spells and feats as well as everything else the DM gives
alter table public.character_grants drop constraint if exists character_grants_data_check;
alter table public.character_grants add constraint character_grants_data_check check (jsonb_typeof(data) = 'object' and length(data::text) <= 100000);

-- =====================================================================
--  Custom spells and feats: a player writes one for their character and asks the DM. The DM can edit it,
--  then approves it (custom_approve puts it into character_grants, which only the DM writes), sends it back
--  with a note, or turns it down. A player can't approve their own or change one once it's approved.
-- =====================================================================
create table if not exists public.custom_requests (
  id           uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters(id) on delete cascade,
  kind         text not null check (kind in ('spell', 'feat')),
  data         jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) <= 6000),
  status       text not null default 'pending' check (status in ('pending', 'returned', 'declined', 'approved')),
  dm_note      text check (dm_note is null or length(dm_note) <= 600),
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists custom_requests_char_idx on public.custom_requests(character_id, created_at desc);
create or replace function public.owns_character(ch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.characters c where c.id = ch and c.owner_id = auth.uid())
$$;
revoke all on function public.owns_character(uuid) from public, anon;
grant execute on function public.owns_character(uuid) to authenticated;
alter table public.custom_requests enable row level security;
revoke all on public.custom_requests from anon;
drop policy if exists "custom: owner or DM reads" on public.custom_requests;
drop policy if exists "custom: owner asks" on public.custom_requests;
drop policy if exists "custom: owner edits an open one" on public.custom_requests;
drop policy if exists "custom: DM answers" on public.custom_requests;
drop policy if exists "custom: owner withdraws, DM clears" on public.custom_requests;
create policy "custom: owner or DM reads" on public.custom_requests for select to authenticated using (public.is_admin() or public.owns_character(character_id));
create policy "custom: owner asks" on public.custom_requests for insert to authenticated with check (public.owns_character(character_id) and status = 'pending' and dm_note is null);
create policy "custom: owner edits an open one" on public.custom_requests for update to authenticated
  using (public.owns_character(character_id) and status in ('pending', 'returned'))
  with check (public.owns_character(character_id) and status = 'pending');
create policy "custom: DM answers" on public.custom_requests for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "custom: owner withdraws, DM clears" on public.custom_requests for delete to authenticated
  using (public.is_admin() or (public.owns_character(character_id) and status <> 'approved'));

-- approve: the DM's final version goes onto the character (character_grants.data.customs) and the request is closed
create or replace function public.custom_approve(rid uuid, item jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r public.custom_requests;
begin
  if not public.is_admin() then raise exception 'Only the DM can approve this'; end if;
  if jsonb_typeof(item) <> 'object' or length(item::text) > 6000 then raise exception 'That spell or feat is too long'; end if;
  select * into r from public.custom_requests where id = rid for update;
  if not found then raise exception 'That request has gone'; end if;
  if r.status = 'approved' then raise exception 'That one is already approved'; end if;
  insert into public.character_grants (character_id, data, updated_at, updated_by)
    values (r.character_id, jsonb_build_object('customs', jsonb_build_array(item)), now(), auth.uid())
  on conflict (character_id) do update
    set data = jsonb_set(public.character_grants.data, '{customs}', coalesce(public.character_grants.data->'customs', '[]'::jsonb) || jsonb_build_array(item)),
        updated_at = now(), updated_by = auth.uid();
  update public.custom_requests set status = 'approved', data = item, dm_note = null, updated_at = now() where id = rid;
end $$;
revoke all on function public.custom_approve(uuid, jsonb) from public, anon;
grant execute on function public.custom_approve(uuid, jsonb) to authenticated;

-- =====================================================================
--  Final classes: DM-only until the DM lets a player see them.
--  The text itself isn't in this repo (it's loaded from the separate finals-data folder, like the bestiary):
--  this only makes the tables. A player reads a class's finals once final_access has a row for them with that
--  class, or with '*' (every class). The new Mage schools are drafts and stay with the DM.
-- =====================================================================
create table if not exists public.finals (
  id         text primary key,
  kind       text not null check (kind in ('class', 'school')),
  class_id   text not null,
  sort       int  not null default 0,
  data       jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now()
);
create table if not exists public.final_access (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  class_id   text not null check (length(class_id) between 1 and 60),
  granted_at timestamptz not null default now(),
  primary key (user_id, class_id)
);
alter table public.finals enable row level security;
alter table public.final_access enable row level security;
revoke all on public.finals from anon;
revoke all on public.final_access from anon;
drop policy if exists "DM, or a player let in" on public.finals;
drop policy if exists "DM loads finals" on public.finals;
drop policy if exists "DM or the player reads" on public.final_access;
drop policy if exists "DM lets players in" on public.final_access;
create policy "DM, or a player let in" on public.finals for select to authenticated using (
  public.is_admin() or (kind = 'class' and exists (select 1 from public.final_access a
    where a.user_id = auth.uid() and (a.class_id = '*' or a.class_id = finals.class_id))));
create policy "DM loads finals" on public.finals for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "DM or the player reads" on public.final_access for select to authenticated using (public.is_admin() or user_id = auth.uid());
create policy "DM lets players in" on public.final_access for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- =====================================================================
--  Site settings the DM sets for everyone (DM → Site → Effects saves key 'fx').
--  Anyone can read them, signed in or not; only the DM can change them.
-- =====================================================================
create table if not exists public.site_settings (
  key        text primary key check (length(key) between 1 and 40),
  value      jsonb not null default '{}'::jsonb check (jsonb_typeof(value) = 'object' and length(value::text) <= 4000),
  updated_at timestamptz not null default now()
);
alter table public.site_settings enable row level security;
drop policy if exists "Anyone reads site settings" on public.site_settings;
drop policy if exists "DM changes site settings" on public.site_settings;
create policy "Anyone reads site settings" on public.site_settings for select to anon, authenticated using (true);
create policy "DM changes site settings" on public.site_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.site_settings to anon, authenticated;
grant insert, update, delete on public.site_settings to authenticated;

-- =====================================================================
--  Battle maps, on the table screen. The DM uploads encounter maps (bucket "battlemaps", private, under the
--  map's id) or uses a revealed atlas map, lines a grid up on it, and puts tokens on it: the party, the fight's
--  enemies, or anything else. Players see the maps and the tokens that aren't hidden, and move only their own
--  character's token (battle_move). Everyone can place spell templates (battle_template); the DM paints the fog.
--  battle_state holds which map is up, whether the table screen shows it, and the templates.
-- =====================================================================
create table if not exists public.battle_maps (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name        text not null check (length(name) between 1 and 120),
  image_path  text check (image_path is null or image_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$'),
  atlas_id    uuid references public.atlas(id) on delete set null,
  grid        jsonb not null default '{"size": 70, "ox": 0, "oy": 0, "feet": 5}'::jsonb check (length(grid::text) <= 400),
  fog         jsonb not null default '{"base": "clear", "flip": []}'::jsonb check (length(fog::text) <= 60000),
  created_at  timestamptz not null default now()
);
create index if not exists battle_maps_campaign_idx on public.battle_maps(campaign_id, created_at desc);
create table if not exists public.battle_tokens (
  id           uuid primary key default gen_random_uuid(),
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  map_id       uuid not null references public.battle_maps(id) on delete cascade,
  kind         text not null default 'foe' check (kind in ('pc', 'foe', 'npc', 'marker')),
  character_id uuid references public.characters(id) on delete cascade,
  label        text not null check (length(label) between 1 and 60),
  x            int not null default 0 check (x between -10 and 1000),
  y            int not null default 0 check (y between -10 and 1000),
  size         int not null default 1 check (size between 1 and 6),
  colour       text check (colour is null or colour ~ '^#[0-9a-fA-F]{6}$'),
  hidden       boolean not null default false,
  updated_at   timestamptz not null default now()
);
create index if not exists battle_tokens_map_idx on public.battle_tokens(map_id);
create table if not exists public.battle_state (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb check (length(data::text) <= 30000),
  updated_at  timestamptz not null default now()
);
alter table public.battle_maps   enable row level security;
alter table public.battle_tokens enable row level security;
alter table public.battle_state  enable row level security;
revoke all on public.battle_maps, public.battle_tokens, public.battle_state from anon;
drop policy if exists "the party sees the maps" on public.battle_maps;
drop policy if exists "DM makes maps" on public.battle_maps;
drop policy if exists "the party sees tokens that aren't hidden" on public.battle_tokens;
drop policy if exists "DM places tokens" on public.battle_tokens;
drop policy if exists "the party sees the battle" on public.battle_state;
drop policy if exists "DM runs the battle" on public.battle_state;
create policy "the party sees the maps" on public.battle_maps for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "DM makes maps" on public.battle_maps for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "the party sees tokens that aren't hidden" on public.battle_tokens for select to authenticated using (public.is_admin() or (not hidden and public.is_member(campaign_id)));
create policy "DM places tokens" on public.battle_tokens for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "the party sees the battle" on public.battle_state for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "DM runs the battle" on public.battle_state for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- a player moves their own character's token (the DM moves anything straight in the table)
create or replace function public.battle_move(t uuid, nx int, ny int) returns void
language plpgsql security definer set search_path = public as $$
declare tok public.battle_tokens;
begin
  select * into tok from public.battle_tokens where id = t;
  if tok.id is null or tok.hidden then raise exception 'That token isn''t on the map.'; end if;
  if not public.is_admin() then
    if not (tok.kind = 'pc' or tok.companion_id is not null) or tok.character_id is null or not public.is_member(tok.campaign_id)
       or not exists (select 1 from public.characters c where c.id = tok.character_id and c.owner_id = auth.uid()) then
      raise exception 'You can only move your own character and companions.';
    end if;
  end if;
  update public.battle_tokens set x = greatest(-10, least(1000, nx)), y = greatest(-10, least(1000, ny)), updated_at = now() where id = t;
end $$;
revoke all on function public.battle_move(uuid, int, int) from public, anon;
grant execute on function public.battle_move(uuid, int, int) to authenticated;

-- anyone at the table places or takes back a spell template; the DM can take back anyone's
create or replace function public.battle_template(c uuid, add_t jsonb default null, remove_id text default null) returns void
language plpgsql security definer set search_path = public as $$
declare cur jsonb; list jsonb; keep jsonb := '[]'::jsonb; x jsonb;
begin
  if not (public.is_admin() or public.is_member(c)) then raise exception 'You''re not at this table.'; end if;
  select data into cur from public.battle_state where campaign_id = c;
  cur := coalesce(cur, '{}'::jsonb);
  list := coalesce(cur->'templates', '[]'::jsonb);
  if remove_id is not null then
    for x in select * from jsonb_array_elements(list) loop
      if x->>'id' = remove_id and (public.is_admin() or x->>'by' = auth.uid()::text) then continue; end if;
      keep := keep || jsonb_build_array(x);
    end loop;
    list := keep;
  end if;
  if add_t is not null then
    if jsonb_typeof(add_t) <> 'object' or length(add_t::text) > 400 then raise exception 'That template doesn''t look right.'; end if;
    if jsonb_array_length(list) >= 40 then raise exception 'There are too many templates on the map. Clear some first.'; end if;
    list := list || jsonb_build_array(add_t || jsonb_build_object('by', auth.uid()::text, 'id', coalesce(add_t->>'id', gen_random_uuid()::text)));
  end if;
  insert into public.battle_state (campaign_id, data, updated_at) values (c, jsonb_set(cur, '{templates}', list), now())
    on conflict (campaign_id) do update set data = jsonb_set(public.battle_state.data, '{templates}', list), updated_at = now();
end $$;
revoke all on function public.battle_template(uuid, jsonb, text) from public, anon;
grant execute on function public.battle_template(uuid, jsonb, text) to authenticated;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('battlemaps', 'battlemaps', false, 8388608, array['image/webp', 'image/jpeg', 'image/png', 'image/gif'])
      on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists "battle maps: the party" on storage.objects';
    execute 'drop policy if exists "battle maps: DM uploads" on storage.objects';
    execute 'drop policy if exists "battle maps: DM changes" on storage.objects';
    execute 'drop policy if exists "battle maps: DM deletes" on storage.objects';
    execute $p$create policy "battle maps: the party" on storage.objects for select to authenticated using (
      bucket_id = 'battlemaps' and (public.is_admin() or exists (
        select 1 from public.battle_maps m where m.id::text = split_part(storage.objects.name, '/', 1) and public.is_member(m.campaign_id))))$p$;
    execute $p$create policy "battle maps: DM uploads" on storage.objects for insert to authenticated with check (bucket_id = 'battlemaps' and public.is_admin())$p$;
    execute $p$create policy "battle maps: DM changes" on storage.objects for update to authenticated using (bucket_id = 'battlemaps' and public.is_admin())$p$;
    execute $p$create policy "battle maps: DM deletes" on storage.objects for delete to authenticated using (bucket_id = 'battlemaps' and public.is_admin())$p$;
  end if;
end $$;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'battle_maps') then
      alter publication supabase_realtime add table public.battle_maps;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'battle_tokens') then
      alter publication supabase_realtime add table public.battle_tokens;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'battle_state') then
      alter publication supabase_realtime add table public.battle_state;
    end if;
  end if;
end $$;

-- =====================================================================
--  Keeping the project awake. Supabase pauses a free project after a week with little database activity, so a
--  scheduled job (.github/workflows/keep-supabase-awake.yml) calls this every few days with the public key.
--  It reads nothing and changes nothing.
-- =====================================================================
create or replace function public.keep_alive() returns timestamptz
language sql stable set search_path = public as $$ select now() $$;
revoke all on function public.keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;

-- =====================================================================
--  Battle map pings and token auras.
--  battle_ping: anyone at the table flashes a square on every screen (kept in battle_state.data.ping); the DM's can
--  also bring everyone's view there (pull). battle_aura: a ring round a token, set by the DM or the character's player.
-- =====================================================================
alter table public.battle_tokens add column if not exists aura jsonb check (aura is null or (jsonb_typeof(aura) = 'object' and length(aura::text) <= 200));
create or replace function public.battle_ping(c uuid, m text, px numeric, py numeric, pid text, pull boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare ping jsonb;
begin
  if not (public.is_admin() or public.is_member(c)) then raise exception 'You''re not at this table.'; end if;
  if px < -10 or px > 1000 or py < -10 or py > 1000 then raise exception 'That''s off the map.'; end if;
  ping := jsonb_build_object('id', left(coalesce(pid, gen_random_uuid()::text), 40), 'm', left(coalesce(m, ''), 40), 'x', px, 'y', py,
    'by', auth.uid()::text, 'at', now(), 'pull', coalesce(pull, false) and public.is_admin());
  insert into public.battle_state (campaign_id, data, updated_at) values (c, jsonb_build_object('ping', ping), now())
    on conflict (campaign_id) do update set data = public.battle_state.data || jsonb_build_object('ping', ping), updated_at = now();
end $$;
revoke all on function public.battle_ping(uuid, text, numeric, numeric, text, boolean) from public, anon;
grant execute on function public.battle_ping(uuid, text, numeric, numeric, text, boolean) to authenticated;
create or replace function public.battle_aura(t uuid, aura jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare k public.battle_tokens;
begin
  select * into k from public.battle_tokens where id = t;
  if not found then raise exception 'That token has gone.'; end if;
  if not (public.is_admin() or ((k.kind = 'pc' or k.companion_id is not null) and exists (select 1 from public.characters c where c.id = k.character_id and c.owner_id = auth.uid()))) then
    raise exception 'Only the DM, or this character''s player, can change its aura.';
  end if;
  if aura is not null and (jsonb_typeof(aura) <> 'object' or coalesce((aura->>'ft')::int, 0) not between 1 and 120 or length(coalesce(aura->>'name', '')) > 40) then
    raise exception 'An aura is 1 to 120 ft, with a short name.';
  end if;
  update public.battle_tokens set aura = case when aura is null then null else jsonb_build_object('ft', (aura->>'ft')::int, 'name', left(coalesce(aura->>'name', ''), 40)) end,
    updated_at = now() where id = t;
end $$;
revoke all on function public.battle_aura(uuid, jsonb) from public, anon;
grant execute on function public.battle_aura(uuid, jsonb) to authenticated;


-- =====================================================================
--  Companions: summons, tames, mounts and familiars, each with its own card (HP, Min hit, stats, attacks).
--  A player fills a card in and the DM approves it (and may change the numbers), sends it back, or turns it down.
--  Spell and Summoner summons are templates: once approved, Summon makes a fresh copy for the fight (temp), and
--  copies go when the fight ends, or when the caster stops concentrating on the spell. Tames, mounts and
--  familiars are kept. Live state (HP, temp HP, statuses, wildness) changes only through companion_play.
-- =====================================================================
create table if not exists public.companions (
  id           uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters(id) on delete cascade,
  kind         text not null check (kind in ('summon', 'spell', 'tame', 'mount', 'familiar')),
  name         text not null check (length(name) between 1 and 80),
  is_template  boolean not null default false,
  template_id  uuid references public.companions(id) on delete cascade,
  temp         boolean not null default false,
  data         jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and length(data::text) <= 8000),
  live         jsonb not null default '{}'::jsonb check (jsonb_typeof(live) = 'object' and length(live::text) <= 4000),
  status       text not null default 'pending' check (status in ('pending', 'returned', 'declined', 'approved')),
  dm_note      text check (dm_note is null or length(dm_note) <= 600),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists companions_char_idx on public.companions(character_id);
alter table public.companions enable row level security;
revoke all on public.companions from anon, authenticated;
grant select, delete on public.companions to authenticated;
drop policy if exists "companions: owner, DM, or the party once approved" on public.companions;
drop policy if exists "companions: owner or DM lets one go" on public.companions;
create policy "companions: owner, DM, or the party once approved" on public.companions for select to authenticated
  using (public.is_admin() or public.owns_character(character_id) or (status = 'approved' and public.play_visible(character_id)));
create policy "companions: owner or DM lets one go" on public.companions for delete to authenticated
  using (public.is_admin() or public.owns_character(character_id));

create or replace function public.companion_clean(d jsonb) returns jsonb
language sql immutable as $$
  select case when d is null or jsonb_typeof(d) <> 'object' then '{}'::jsonb else d - 'conc' end
$$;

-- a player writes or rewrites a card (it goes to the DM); the DM's own cards are approved straight away
create or replace function public.companion_save(cid uuid, ch uuid, k text, nm text, d jsonb, tpl boolean default false) returns public.companions
language plpgsql security definer set search_path = public as $$
declare r public.companions; adm boolean := public.is_admin();
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if k not in ('summon', 'spell', 'tame', 'mount', 'familiar') then raise exception 'Pick what kind of companion it is'; end if;
  nm := left(trim(coalesce(nm, '')), 80);
  if nm = '' then raise exception 'Give it a name'; end if;
  d := public.companion_clean(d);
  if length(d::text) > 8000 then raise exception 'That card is too long'; end if;
  tpl := coalesce(tpl, false) or k in ('summon', 'spell');
  if cid is null then
    if not (adm or public.owns_character(ch)) then raise exception 'That is not your character'; end if;
    insert into public.companions (character_id, kind, name, is_template, data, status, live)
      values (ch, k, nm, tpl, d, case when adm then 'approved' else 'pending' end,
        case when adm and not tpl then jsonb_build_object('hp', coalesce((d->>'max')::int, 0)) else '{}'::jsonb end)
      returning * into r;
    return r;
  end if;
  select * into r from public.companions where id = cid for update;
  if not found then raise exception 'That companion has gone'; end if;
  if r.template_id is not null then raise exception 'Change the summon itself, not this copy'; end if;
  if not adm then
    if not public.owns_character(r.character_id) then raise exception 'That is not your companion'; end if;
    if r.status = 'approved' then raise exception 'Your DM has approved this one; ask them to change it'; end if;
  end if;
  update public.companions set kind = k, name = nm, is_template = tpl, data = d,
    status = case when adm then r.status else 'pending' end, updated_at = now()
    where id = cid returning * into r;
  return r;
end $$;
revoke all on function public.companion_save(uuid, uuid, text, text, jsonb, boolean) from public, anon;
grant execute on function public.companion_save(uuid, uuid, text, text, jsonb, boolean) to authenticated;

-- the DM approves (with any changes), sends back with a note, or turns down
create or replace function public.companion_review(cid uuid, verdict text, nm text default null, d jsonb default null, note text default null) returns public.companions
language plpgsql security definer set search_path = public as $$
declare r public.companions;
begin
  if not public.is_admin() then raise exception 'Only the DM can do that'; end if;
  if verdict not in ('approve', 'return', 'decline') then raise exception 'Approve, send back or turn down'; end if;
  select * into r from public.companions where id = cid for update;
  if not found then raise exception 'That companion has gone'; end if;
  if d is not null then d := public.companion_clean(d); if length(d::text) > 8000 then raise exception 'That card is too long'; end if; end if;
  update public.companions set
    name = coalesce(nullif(left(trim(coalesce(nm, '')), 80), ''), name),
    data = coalesce(d, data),
    status = case verdict when 'approve' then 'approved' when 'return' then 'returned' else 'declined' end,
    dm_note = case when verdict = 'approve' then null else left(note, 600) end,
    live = case when verdict = 'approve' and not is_template and not (live ? 'hp') then jsonb_build_object('hp', coalesce((coalesce(d, data)->>'max')::int, 0)) else live end,
    updated_at = now()
    where id = cid returning * into r;
  return r;
end $$;
revoke all on function public.companion_review(uuid, text, text, jsonb, text) from public, anon;
grant execute on function public.companion_review(uuid, text, text, jsonb, text) to authenticated;

-- Summon: a fresh copy of an approved template for this fight, at full HP (on the battle map too, next to its
-- caster, when the campaign's battle map is up and the caster has a token there)
create or replace function public.companion_summon(tid uuid, conc boolean default false) returns public.companions
language plpgsql security definer set search_path = public as $$
declare t public.companions; r public.companions; camp uuid; st jsonb; pc public.battle_tokens; n int;
begin
  select * into t from public.companions where id = tid;
  if not found or not t.is_template then raise exception 'That summon has gone'; end if;
  if not (public.is_admin() or public.owns_character(t.character_id)) then raise exception 'That is not your summon'; end if;
  if t.status <> 'approved' then raise exception 'Your DM hasn''t approved this summon yet'; end if;
  select count(*) into n from public.companions where template_id = tid;
  insert into public.companions (character_id, kind, name, is_template, template_id, temp, data, live, status)
    values (t.character_id, t.kind, case when n > 0 then left(t.name, 76) || ' ' || (n + 1) else t.name end, false, tid, true,
      t.data || jsonb_build_object('conc', coalesce(conc, false)), jsonb_build_object('hp', coalesce((t.data->>'max')::int, 0)), 'approved')
    returning * into r;
  select campaign_id into camp from public.characters where id = t.character_id;
  if camp is not null and to_regclass('public.battle_state') is not null then
    select data into st from public.battle_state where campaign_id = camp;
    if st is not null and coalesce((st->>'on')::boolean, false) and st->>'map' is not null then
      select * into pc from public.battle_tokens where map_id = (st->>'map')::uuid and character_id = t.character_id and kind = 'pc' limit 1;
      if pc.id is not null then
        insert into public.battle_tokens (campaign_id, map_id, kind, character_id, companion_id, label, x, y, size)
          values (camp, pc.map_id, 'npc', t.character_id, r.id, left(r.name, 60), least(1000, pc.x + 1), pc.y, 1);
      end if;
    end if;
  end if;
  return r;
end $$;
revoke all on function public.companion_summon(uuid, boolean) from public, anon;
grant execute on function public.companion_summon(uuid, boolean) to authenticated;

-- live state, like play_change: damage comes off temp HP first; patch replaces whole keys (statuses, temp, wildness…)
create or replace function public.companion_play(cid uuid, hp_delta int default 0, patch jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.companions; d jsonb; hp int; mx int; tmp int; dmg int; t int;
begin
  select * into r from public.companions where id = cid for update;
  if not found then raise exception 'That companion has gone'; end if;
  if not (public.is_admin() or public.owns_character(r.character_id)) then raise exception 'Only its player, or the DM, can change this'; end if;
  if r.is_template or r.status <> 'approved' then raise exception 'Only an approved companion has HP to track'; end if;
  if patch is null or jsonb_typeof(patch) <> 'object' then patch := '{}'::jsonb; end if;
  if length(patch::text) > 3000 then raise exception 'That''s too much to save at once'; end if;
  d := r.live || (patch - 'hp');
  if patch ? 'hp' then d := d || jsonb_build_object('hp', greatest(0, (patch->>'hp')::int)); end if;
  if coalesce(hp_delta, 0) <> 0 then
    mx := coalesce((r.data->>'max')::int, 0); hp := coalesce((d->>'hp')::int, mx); tmp := greatest(0, coalesce((d->>'temp')::int, 0));
    if hp_delta < 0 then dmg := -hp_delta; t := least(tmp, dmg); tmp := tmp - t; dmg := dmg - t; hp := greatest(0, hp - dmg);
    else hp := case when mx > 0 then least(mx, hp + hp_delta) else hp + hp_delta end; end if;
    d := d || jsonb_build_object('hp', hp, 'temp', tmp);
  end if;
  update public.companions set live = d, updated_at = now() where id = cid;
  return d;
end $$;
revoke all on function public.companion_play(uuid, int, jsonb) from public, anon;
grant execute on function public.companion_play(uuid, int, jsonb) to authenticated;

-- a roll in the companion's name (its attacks, its initiative), into the campaign's dice log
create or replace function public.companion_roll(cid uuid, what text, dice text, need int default null, mode text default 'normal', bonus int default 0) returns public.rolls
language plpgsql security definer set search_path = public as $$
declare r public.companions; camp uuid; row public.rolls;
begin
  select * into r from public.companions where id = cid;
  if not found then raise exception 'That companion has gone'; end if;
  if not (public.is_admin() or public.owns_character(r.character_id)) then raise exception 'That is not your companion'; end if;
  select campaign_id into camp from public.characters where id = r.character_id;
  if camp is null then raise exception 'Put the character in a campaign to roll into its dice log'; end if;
  row := public.roll_dice(camp, r.character_id, what, dice, need, mode, bonus, 0, false, false);
  update public.rolls set who = left(r.name, 80), detail = detail || jsonb_build_object('companion', r.id) where id = row.id returning * into row;
  return row;
end $$;
revoke all on function public.companion_roll(uuid, text, text, int, text, int) from public, anon;
grant execute on function public.companion_roll(uuid, text, text, int, text, int) to authenticated;

-- the fight is over: every summoned copy belonging to these characters goes
create or replace function public.companion_end_fight(chars uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'Only the DM ends fights'; end if;
  delete from public.companions where temp and character_id = any(coalesce(chars, '{}'::uuid[]));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.companion_end_fight(uuid[]) from public, anon;
grant execute on function public.companion_end_fight(uuid[]) to authenticated;

-- a kept companion (a tame, a mount, a familiar) put on the battle map beside its owner
create or replace function public.companion_token(cid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.companions; camp uuid; st jsonb; pc public.battle_tokens; mp uuid;
begin
  select * into r from public.companions where id = cid;
  if not found or r.is_template or r.status <> 'approved' then raise exception 'Only an approved companion goes on the map'; end if;
  if not (public.is_admin() or public.owns_character(r.character_id)) then raise exception 'That is not your companion'; end if;
  select campaign_id into camp from public.characters where id = r.character_id;
  select data into st from public.battle_state where campaign_id = camp;
  if camp is null or st is null or not coalesce((st->>'on')::boolean, false) or st->>'map' is null then raise exception 'The battle map isn''t up'; end if;
  mp := (st->>'map')::uuid;
  if exists (select 1 from public.battle_tokens where map_id = mp and companion_id = cid) then return; end if;
  select * into pc from public.battle_tokens where map_id = mp and character_id = r.character_id and kind = 'pc' limit 1;
  insert into public.battle_tokens (campaign_id, map_id, kind, character_id, companion_id, label, x, y, size)
    values (camp, mp, 'npc', r.character_id, r.id, left(r.name, 60), coalesce(least(1000, pc.x + 1), 1), coalesce(pc.y, 1),
      case when r.kind = 'mount' then 2 else 1 end);
end $$;
revoke all on function public.companion_token(uuid) from public, anon;
grant execute on function public.companion_token(uuid) to authenticated;

alter table public.battle_tokens add column if not exists companion_id uuid references public.companions(id) on delete cascade;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'companions') then
    alter publication supabase_realtime add table public.companions;
  end if;
end $$;

-- =====================================================================
--  The calendar: each campaign's in-world date (a day number counted by the world calendar, whose weekdays and
--  months live in site_settings 'calendar'), a log of days passed and journeys, where the party is, and events
--  pinned to days. Players see an event only once the DM shows it. Atlas maps get a scale (two pins and the miles
--  between them) for measuring routes.
-- =====================================================================
create table if not exists public.campaign_calendar (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  day         int not null check (day between 0 and 100000000),
  log         jsonb not null default '[]'::jsonb check (jsonb_typeof(log) = 'array' and length(log::text) <= 60000),
  here        jsonb check (here is null or (jsonb_typeof(here) = 'object' and length(here::text) <= 400)),
  updated_at  timestamptz not null default now()
);
alter table public.campaign_calendar enable row level security;
revoke all on public.campaign_calendar from anon;
drop policy if exists "calendar: the party reads" on public.campaign_calendar;
drop policy if exists "calendar: DM keeps it" on public.campaign_calendar;
create policy "calendar: the party reads" on public.campaign_calendar for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "calendar: DM keeps it" on public.campaign_calendar for all to authenticated using (public.is_admin()) with check (public.is_admin());

create table if not exists public.calendar_events (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  day         int not null check (day between 0 and 100000000),
  title       text not null check (length(title) between 1 and 120),
  note        text check (note is null or length(note) <= 2000),
  shown       boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists calendar_events_camp_idx on public.calendar_events(campaign_id, day);
alter table public.calendar_events enable row level security;
revoke all on public.calendar_events from anon;
drop policy if exists "events: shown ones to the party" on public.calendar_events;
drop policy if exists "events: DM keeps them" on public.calendar_events;
create policy "events: shown ones to the party" on public.calendar_events for select to authenticated using (public.is_admin() or (shown and public.is_member(campaign_id)));
create policy "events: DM keeps them" on public.calendar_events for all to authenticated using (public.is_admin()) with check (public.is_admin());

alter table public.contracts add column if not exists due_day int check (due_day is null or due_day between 0 and 100000000);

create table if not exists public.atlas_scale (
  map_id     uuid primary key references public.atlas(id) on delete cascade,
  a          uuid not null references public.atlas_pins(id) on delete cascade,
  b          uuid not null references public.atlas_pins(id) on delete cascade,
  miles      numeric not null check (miles > 0 and miles <= 100000),
  aspect     real not null default 1 check (aspect > 0 and aspect < 20),
  updated_at timestamptz not null default now(),
  check (a <> b)
);
alter table public.atlas_scale enable row level security;
revoke all on public.atlas_scale from anon;
drop policy if exists "scale: with a revealed map" on public.atlas_scale;
drop policy if exists "scale: DM sets it" on public.atlas_scale;
create policy "scale: with a revealed map" on public.atlas_scale for select to authenticated using (
  public.is_admin() or exists (select 1 from public.atlas x where x.id = map_id and x.revealed));
create policy "scale: DM sets it" on public.atlas_scale for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'campaign_calendar') then
    alter publication supabase_realtime add table public.campaign_calendar;
  end if;
end $$;

-- =====================================================================
--  DM prep toolkit (Dec 2026)
--  Volume IV: the monsters the DM makes in the monster maker. DM only, like the rest of the bestiary.
--  Handing a character over: the DM builds a character (a pregen, an ally, a stand-in) on their own account
--  and gives it to a player, who then owns it like any other. "keep_copy" leaves a copy with the DM for next time.
-- =====================================================================
create table if not exists public.made_monsters (
  id         text primary key check (id ~ '^my-[a-z0-9-]{1,80}$'),
  data       jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) <= 60000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists made_monsters_touch on public.made_monsters;
create trigger made_monsters_touch before update on public.made_monsters
  for each row execute function public.touch_updated_at();
alter table public.made_monsters enable row level security;
revoke all on public.made_monsters from anon;
grant select, insert, update, delete on public.made_monsters to authenticated;
drop policy if exists "made monsters: DM only" on public.made_monsters;
create policy "made monsters: DM only" on public.made_monsters for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.character_hand_over(cid uuid, to_user uuid, camp uuid default null, keep_copy boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare ch public.characters; copy_id uuid;
begin
  if not public.is_admin() then raise exception 'Only the DM can hand characters over'; end if;
  select * into ch from public.characters where id = cid for update;
  if not found then raise exception 'That character doesn''t exist any more'; end if;
  if ch.owner_id <> auth.uid() then raise exception 'You can only hand over your own characters'; end if;
  if to_user = auth.uid() then raise exception 'Choose a player to give it to'; end if;
  if not exists (select 1 from public.profiles where id = to_user) then raise exception 'That player doesn''t exist'; end if;
  if camp is not null and not exists (select 1 from public.campaign_members where campaign_id = camp and user_id = to_user) then
    raise exception 'That player isn''t in that campaign';
  end if;
  if keep_copy then
    insert into public.characters (owner_id, name, summary, data, campaign_id)
    values (auth.uid(), ch.name, ch.summary, ch.data, null) returning id into copy_id;
  end if;
  update public.characters set owner_id = to_user, campaign_id = camp where id = cid;
  return copy_id;
end $$;
revoke all on function public.character_hand_over(uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.character_hand_over(uuid, uuid, uuid, boolean) to authenticated;

-- =====================================================================
--  The story so far (Dec 2026)
--  Quests: the party's open threads, written by the DM and revealed when the party learns of them.
--    quests holds what the players may see; quest_secrets (DM only) holds the DM's note and the objectives
--    not yet revealed, so nothing hidden is ever sent to a player's browser.
--  sessions.story: what happened in a session (events, dice stats, awards, the in-world date), saved with its recap.
--  heroes: the Hall of heroes. A retired or fallen character's last sheet is kept here for the campaign,
--    and the character leaves the party (it stays in its owner's list).
-- =====================================================================
create table if not exists public.quests (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  title       text not null check (length(trim(title)) between 1 and 120),
  summary     text not null default '' check (length(summary) <= 4000),
  objectives  jsonb not null default '[]'::jsonb check (jsonb_typeof(objectives) = 'array' and length(objectives::text) <= 20000),
  links       jsonb not null default '{}'::jsonb check (jsonb_typeof(links) = 'object' and length(links::text) <= 4000),
  status      text not null default 'open' check (status in ('open', 'done', 'failed')),
  revealed    boolean not null default false,
  sort        int not null default 0,
  done_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists quests_campaign_idx on public.quests(campaign_id, status);
drop trigger if exists quests_touch on public.quests;
create trigger quests_touch before update on public.quests for each row execute function public.touch_updated_at();
alter table public.quests enable row level security;
revoke all on public.quests from anon;
grant select, insert, update, delete on public.quests to authenticated;
drop policy if exists "the party reads revealed quests" on public.quests;
create policy "the party reads revealed quests" on public.quests for select to authenticated
  using (public.is_admin() or (revealed and public.is_member(campaign_id)));
drop policy if exists "the DM writes quests" on public.quests;
create policy "the DM writes quests" on public.quests for all to authenticated using (public.is_admin()) with check (public.is_admin());

create table if not exists public.quest_secrets (
  quest_id   uuid primary key references public.quests(id) on delete cascade,
  note       text not null default '' check (length(note) <= 8000),
  objectives jsonb not null default '[]'::jsonb check (jsonb_typeof(objectives) = 'array' and length(objectives::text) <= 20000)
);
alter table public.quest_secrets enable row level security;
revoke all on public.quest_secrets from anon;
grant select, insert, update, delete on public.quest_secrets to authenticated;
drop policy if exists "quest secrets: DM only" on public.quest_secrets;
create policy "quest secrets: DM only" on public.quest_secrets for all to authenticated using (public.is_admin()) with check (public.is_admin());

alter table public.sessions add column if not exists story jsonb not null default '{}'::jsonb;
do $$ begin
  alter table public.sessions add constraint sessions_story_size check (jsonb_typeof(story) = 'object' and length(story::text) <= 60000);
exception when duplicate_object then null; end $$;
grant update (story) on public.sessions to authenticated;
-- only the DM writes a session's story (a player who started a session can still change its title and date)
create or replace function public.sessions_story_guard() returns trigger language plpgsql as $$
begin
  if new.story is distinct from old.story and not public.is_admin() then raise exception 'Only the DM can change a session''s story'; end if;
  return new;
end $$;
drop trigger if exists sessions_story_guard on public.sessions;
create trigger sessions_story_guard before update on public.sessions for each row execute function public.sessions_story_guard();

create table if not exists public.heroes (
  id           uuid primary key default gen_random_uuid(),
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid references public.characters(id) on delete set null,
  owner_id     uuid references public.profiles(id) on delete set null,
  name         text not null check (length(name) <= 120),
  fate         text not null check (fate in ('retired', 'fallen')),
  note         text not null default '' check (length(note) <= 2000),
  data         jsonb not null check (jsonb_typeof(data) = 'object'),
  at           timestamptz not null default now()
);
create index if not exists heroes_campaign_idx on public.heroes(campaign_id, at desc);
alter table public.heroes enable row level security;
revoke all on public.heroes from anon;
grant select, update, delete on public.heroes to authenticated;
drop policy if exists "the party reads its heroes" on public.heroes;
create policy "the party reads its heroes" on public.heroes for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
drop policy if exists "the DM tends the hall" on public.heroes;
create policy "the DM tends the hall" on public.heroes for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "the DM clears the hall" on public.heroes;
create policy "the DM clears the hall" on public.heroes for delete to authenticated using (public.is_admin());

-- the owner or the DM retires a character (or marks it fallen): its last sheet goes into the hall, and it leaves the party
create or replace function public.hero_retire(cid uuid, fate text, note text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare ch public.characters; hid uuid;
begin
  if fate not in ('retired', 'fallen') then raise exception 'Retired or fallen'; end if;
  select * into ch from public.characters where id = cid for update;
  if not found then raise exception 'That character doesn''t exist any more'; end if;
  if ch.owner_id <> auth.uid() and not public.is_admin() then raise exception 'Only its player or the DM can do that'; end if;
  if ch.campaign_id is null then raise exception 'It isn''t in a campaign'; end if;
  insert into public.heroes (campaign_id, character_id, owner_id, name, fate, note, data)
  values (ch.campaign_id, ch.id, ch.owner_id, ch.name, fate, left(coalesce(note, ''), 2000), ch.data) returning id into hid;
  update public.characters set campaign_id = null,
    data = jsonb_set(ch.data, '{fate}', jsonb_build_object('kind', fate, 'at', now(), 'hero', hid, 'campaign', ch.campaign_id))
  where id = cid;
  return hid;
end $$;
revoke all on function public.hero_retire(uuid, text, text) from public, anon;
grant execute on function public.hero_retire(uuid, text, text) to authenticated;


-- =====================================================================
--  Battle maps: walls, light and what the party can see.
--  battle_maps.vision: { on, amb, walls: [[x1, y1, x2, y2, kind]], lights: [{ id, x, y, b, d, name }] } (the DM sets it).
--  battle_tokens.light: the light a token carries (the DM, or the character's player through battle_light);
--  battle_tokens.sight: how far it sees in the dark, set by the DM (otherwise the race's).
-- =====================================================================
alter table public.battle_maps add column if not exists vision jsonb check (vision is null or (jsonb_typeof(vision) = 'object' and length(vision::text) <= 60000));
alter table public.battle_tokens add column if not exists light jsonb check (light is null or (jsonb_typeof(light) = 'object' and length(light::text) <= 200));
alter table public.battle_tokens add column if not exists sight int check (sight is null or sight between 0 and 1000);
create or replace function public.battle_light(t uuid, light jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare k public.battle_tokens;
begin
  select * into k from public.battle_tokens where id = t;
  if not found then raise exception 'That token has gone.'; end if;
  if not (public.is_admin() or ((k.kind = 'pc' or k.companion_id is not null) and exists (select 1 from public.characters c where c.id = k.character_id and c.owner_id = auth.uid()))) then
    raise exception 'Only the DM, or this character''s player, can change its light.';
  end if;
  if light is not null and (jsonb_typeof(light) <> 'object' or coalesce((light->>'b')::int, 0) not between 0 and 240 or coalesce((light->>'d')::int, 0) not between 0 and 240 or length(coalesce(light->>'name', '')) > 40) then
    raise exception 'A light is up to 240 ft, with a short name.';
  end if;
  update public.battle_tokens set light = case when light is null then null else jsonb_build_object('b', coalesce((light->>'b')::int, 0), 'd', coalesce((light->>'d')::int, 0), 'name', left(coalesce(light->>'name', ''), 40)) end,
    updated_at = now() where id = t;
end $$;
revoke all on function public.battle_light(uuid, jsonb) from public, anon;
grant execute on function public.battle_light(uuid, jsonb) to authenticated;


-- =====================================================================
--  The soundboard (table screen). The DM uploads music, ambience and effects to the private "sounds" bucket, under
--  <campaign id>/<file>, listed in sounds; the party can load a campaign's sounds. What's playing is in
--  table_screen.data.sound, which only the DM writes.
-- =====================================================================
create table if not exists public.sounds (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name        text not null check (length(name) between 1 and 80),
  path        text not null check (path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$'),
  kind        text not null default 'music' check (kind in ('music', 'ambience', 'effect')),
  created_at  timestamptz not null default now()
);
create index if not exists sounds_campaign_idx on public.sounds(campaign_id, name);
alter table public.sounds enable row level security;
revoke all on public.sounds from anon;
drop policy if exists "the party hears the sounds" on public.sounds;
drop policy if exists "DM keeps the sounds" on public.sounds;
create policy "the party hears the sounds" on public.sounds for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "DM keeps the sounds" on public.sounds for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.sounds to authenticated;
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('sounds', 'sounds', false, 26214400, array['audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/webm', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/flac'])
      on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists "sounds: the party" on storage.objects';
    execute 'drop policy if exists "sounds: DM uploads" on storage.objects';
    execute 'drop policy if exists "sounds: DM changes" on storage.objects';
    execute 'drop policy if exists "sounds: DM deletes" on storage.objects';
    execute $p$create policy "sounds: the party" on storage.objects for select to authenticated using (
      bucket_id = 'sounds' and (public.is_admin() or exists (
        select 1 from public.campaigns c where c.id::text = split_part(storage.objects.name, '/', 1) and public.is_member(c.id))))$p$;
    execute $p$create policy "sounds: DM uploads" on storage.objects for insert to authenticated with check (bucket_id = 'sounds' and public.is_admin())$p$;
    execute $p$create policy "sounds: DM changes" on storage.objects for update to authenticated using (bucket_id = 'sounds' and public.is_admin())$p$;
    execute $p$create policy "sounds: DM deletes" on storage.objects for delete to authenticated using (bucket_id = 'sounds' and public.is_admin())$p$;
  end if;
end $$;


-- =====================================================================
--  Rolls to Discord. The DM gives a campaign a Discord webhook (campaign_discord, which only the DM can read);
--  every roll that isn't secret is posted to that channel by the database itself (pg_net), so the link never
--  reaches players' screens. If pg_net isn't there, rolls still work; they just aren't posted.
-- =====================================================================
do $$ begin
  create extension if not exists pg_net;
exception when others then raise notice 'pg_net is not available here: rolls won''t be posted to Discord.';
end $$;
create table if not exists public.campaign_discord (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  webhook     text check (webhook is null or webhook ~ '^https://(ptb\.|canary\.)?discord(app)?\.com/api/webhooks/[0-9]+/[A-Za-z0-9_-]+$'),
  rolls       boolean not null default true,
  updated_at  timestamptz not null default now()
);
alter table public.campaign_discord enable row level security;
revoke all on public.campaign_discord from anon;
drop policy if exists "DM only" on public.campaign_discord;
create policy "DM only" on public.campaign_discord for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.campaign_discord to authenticated;

create or replace function public.discord_post(c uuid, content text) returns boolean
language plpgsql security definer set search_path = public as $$
declare hook text;
begin
  select webhook into hook from public.campaign_discord where campaign_id = c;
  if hook is null then return false; end if;
  begin
    perform net.http_post(url := hook,
      body := jsonb_build_object('content', left(content, 1900), 'username', 'The dice', 'allowed_mentions', jsonb_build_object('parse', '[]'::jsonb)),
      headers := '{"Content-Type": "application/json"}'::jsonb);
  exception when others then return false;
  end;
  return true;
end $$;
revoke all on function public.discord_post(uuid, text) from public, anon, authenticated;

create or replace function public.discord_test(c uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the DM can do that.'; end if;
  return public.discord_post(c, 'The Player''s Handbook is linked to this channel. Rolls from the table will show up here.');
end $$;
revoke all on function public.discord_test(uuid) from public, anon;
grant execute on function public.discord_test(uuid) to authenticated;

create or replace function public.rolls_to_discord() returns trigger
language plpgsql security definer set search_path = public as $$
declare o text := new.detail->>'outcome'; nat text := new.detail->>'nat'; line text;
begin
  if new.hidden or not exists (select 1 from public.campaign_discord d where d.campaign_id = new.campaign_id and d.rolls and d.webhook is not null) then return new; end if;
  line := format('**%s** · %s: **%s**', replace(new.who, '*', ''), replace(new.what, '*', ''), new.total)
    || case when nat = '20' then ' · natural 20' when nat = '1' then ' · natural 1' else '' end
    || case o when 'success' then ' · Success' when 'pass' then ' · Success' when 'fail' then ' · Fail' when 'death' then ' · Death' else '' end;
  perform public.discord_post(new.campaign_id, line);
  return new;
exception when others then return new;   -- a roll is never lost because Discord couldn't be reached
end $$;
drop trigger if exists rolls_to_discord on public.rolls;
create trigger rolls_to_discord after insert on public.rolls for each row execute function public.rolls_to_discord();


-- =====================================================================
--  Phone notifications (web push). Each device that turns notifications on saves its push subscription here
--  (push_subs, its owner's only). When something happens (a handout is shown, the next session's date is offered
--  or picked, a money request is made or answered, it's your turn in a fight), the database calls the "notify"
--  Edge Function (supabase/functions/notify), which sends the push. app_config holds the public VAPID key the
--  devices need; push_config the function's address and shared secret (nobody can read it but the database).
-- =====================================================================
create table if not exists public.app_config (
  key   text primary key check (key ~ '^[a-z_]{1,40}$'),
  value text check (value is null or length(value) <= 2000)
);
alter table public.app_config enable row level security;
revoke all on public.app_config from anon;
drop policy if exists "signed in can read" on public.app_config;
drop policy if exists "DM sets" on public.app_config;
create policy "signed in can read" on public.app_config for select to authenticated using (true);
create policy "DM sets" on public.app_config for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.app_config to authenticated;

create table if not exists public.push_config (
  id     int primary key default 1 check (id = 1),
  url    text check (url is null or url ~* '^https://'),
  secret text check (secret is null or length(secret) between 16 and 200)
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
create or replace function public.push_setup(fn_url text, fn_secret text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the DM can do that.'; end if;
  insert into public.push_config (id, url, secret) values (1, nullif(trim(fn_url), ''), nullif(trim(fn_secret), ''))
    on conflict (id) do update set url = excluded.url, secret = coalesce(excluded.secret, public.push_config.secret);
end $$;
revoke all on function public.push_setup(text, text) from public, anon;
grant execute on function public.push_setup(text, text) to authenticated;
create or replace function public.push_ready() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.push_config where url is not null and secret is not null)
$$;
revoke all on function public.push_ready() from public, anon;
grant execute on function public.push_ready() to authenticated;

create table if not exists public.push_subs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint   text not null unique check (endpoint ~* '^https://' and length(endpoint) <= 1000),
  p256dh     text not null check (length(p256dh) <= 200),
  auth       text not null check (length(auth) <= 100),
  prefs      jsonb not null default '{}'::jsonb check (jsonb_typeof(prefs) = 'object' and length(prefs::text) <= 400),
  device     text check (device is null or length(device) <= 80),
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user_idx on public.push_subs(user_id);
alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon;
drop policy if exists "your own devices" on public.push_subs;
create policy "your own devices" on public.push_subs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.push_subs to authenticated;

-- send a push to these people (only people with a device switched on get it); never stops what called it
create or replace function public.notify(people uuid[], kind text, title text, body text, link text default null) returns void
language plpgsql security definer set search_path = public as $$
declare cfg public.push_config;
begin
  if people is null or cardinality(people) = 0 then return; end if;
  select * into cfg from public.push_config where id = 1;
  if cfg.url is null or cfg.secret is null then return; end if;
  if not exists (select 1 from public.push_subs where user_id = any(people)) then return; end if;
  begin
    perform net.http_post(url := cfg.url,
      body := jsonb_build_object('users', to_jsonb(people), 'kind', kind, 'title', left(title, 80), 'body', left(coalesce(body, ''), 200), 'url', coalesce(link, '')),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', cfg.secret));
  exception when others then null;
  end;
end $$;
revoke all on function public.notify(uuid[], text, text, text, text) from public, anon, authenticated;
-- everyone at a campaign's table (its players and the DMs), less anyone named
create or replace function public.table_people(c uuid, but uuid default null) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct u), '{}') from (
    select user_id as u from public.campaign_members where campaign_id = c
    union select id from public.profiles where is_admin) x where u is distinct from but
$$;
revoke all on function public.table_people(uuid, uuid) from public, anon, authenticated;

create or replace function public.notify_handout() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.shown and (tg_op = 'INSERT' or not old.shown) then
    perform public.notify(coalesce(new.to_users, (select array_agg(user_id) from public.campaign_members where campaign_id = new.campaign_id)),
      'handout', 'A handout from the DM', new.title, '#tab=notes');
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists notify_handout on public.handouts;
create trigger notify_handout after insert or update of shown on public.handouts for each row execute function public.notify_handout();

create or replace function public.notify_next_session() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; label text;
begin
  if new.chosen is not null and (tg_op = 'INSERT' or new.chosen is distinct from old.chosen) then
    select x into o from jsonb_array_elements(new.options) x where x->>'id' = new.chosen;
    label := coalesce(to_char((o->>'at')::timestamp, 'Dy DD Mon, HH24:MI'), 'a new date') || coalesce(' · ' || (o->>'label'), '');
    perform public.notify((select array_agg(user_id) from public.campaign_members where campaign_id = new.campaign_id), 'session', 'Next session', label, '#tab=all');
  elsif jsonb_array_length(new.options) > (case when tg_op = 'INSERT' then 0 else jsonb_array_length(old.options) end) and new.chosen is null then
    perform public.notify((select array_agg(user_id) from public.campaign_members where campaign_id = new.campaign_id), 'session', 'When can you play?', 'The DM offered dates for the next session. Answer on your home page.', '#tab=all');
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists notify_next_session on public.next_session;
create trigger notify_next_session after insert or update on public.next_session for each row execute function public.notify_next_session();

create or replace function public.notify_money() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text; amt text;
begin
  select name into who from public.characters where id = new.character_id;
  amt := case when new.amount_cp >= 10000 then (new.amount_cp / 10000)::text || ' gp' when new.amount_cp >= 100 then (new.amount_cp / 100)::text || ' sp' else new.amount_cp::text || ' cp' end;
  if tg_op = 'INSERT' and new.status = 'pending' then
    perform public.notify(public.table_people(new.campaign_id, new.requested_by), 'money', 'A money request',
      coalesce(who, 'Someone') || ' asks for ' || amt || ' from the party account' || coalesce(': ' || new.reason, '') || '.', '#tab=bank');
  elsif tg_op = 'UPDATE' and new.status <> old.status and new.requested_by is not null then
    perform public.notify(array[new.requested_by], 'money', case new.status when 'approved' then 'Request approved' else 'Request cancelled' end,
      'Your request for ' || amt || case new.status when 'approved' then ' was approved.' else ' was cancelled.' end, '#tab=bank');
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists notify_money on public.money_requests;
create trigger notify_money after insert or update of status on public.money_requests for each row execute function public.notify_money();

create or replace function public.notify_turn() returns trigger
language plpgsql security definer set search_path = public as $$
declare n jsonb; was text; owner uuid;
begin
  if not coalesce((new.data->>'active')::boolean, false) then return new; end if;
  select x into n from jsonb_array_elements(coalesce(new.data->'order', '[]'::jsonb)) x where (x->>'now')::boolean limit 1;
  if n is null or n->>'charId' is null then return new; end if;
  if tg_op = 'UPDATE' then
    select x->>'charId' into was from jsonb_array_elements(coalesce(old.data->'order', '[]'::jsonb)) x where (x->>'now')::boolean limit 1;
    if was is not distinct from n->>'charId' and (old.data->>'round') is not distinct from (new.data->>'round') then return new; end if;
  end if;
  select owner_id into owner from public.characters where id::text = n->>'charId';
  if owner is not null then
    perform public.notify(array[owner], 'turn', 'Your turn', coalesce(n->>'name', 'Your character') || ' is up' || coalesce(', round ' || (new.data->>'round'), '') || '.', '#tab=screen');
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists notify_turn on public.fight_view;
create trigger notify_turn after insert or update on public.fight_view for each row execute function public.notify_turn();
-- "Send me a test" in Settings: a push to your own devices
create or replace function public.notify_test() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not public.push_ready() then return false; end if;
  perform public.notify(array[auth.uid()], 'test', 'Notifications work', 'This device will get news from the table.', '#tab=settings');
  return true;
end $$;
revoke all on function public.notify_test() from public, anon;
grant execute on function public.notify_test() to authenticated;


-- =====================================================================
--  Editing the handbook on the site (editor.js). Each row replaces, removes (body null) or adds one entry of a
--  content file; the site lays them over content/ as it loads. Anyone can read them (the handbook is public);
--  only the DM can change them.
-- =====================================================================
create table if not exists public.content_edits (
  id         uuid primary key default gen_random_uuid(),
  file       text not null check (file in ('race', 'class', 'subclass', 'spell', 'adv', 'god', 'item')),
  grp        text not null default '' check (length(grp) <= 120),
  head       text not null default '' check (length(head) <= 120),
  line       text not null default '' check (length(line) <= 120),
  body       text check (body is null or length(body) <= 60000),
  updated_by uuid default auth.uid() references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (file, grp, head, line)
);
alter table public.content_edits enable row level security;
drop policy if exists "everyone reads the edits" on public.content_edits;
drop policy if exists "DM edits" on public.content_edits;
create policy "everyone reads the edits" on public.content_edits for select to anon, authenticated using (true);
create policy "DM edits" on public.content_edits for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.content_edits to anon;
grant select, insert, update, delete on public.content_edits to authenticated;

-- =====================================================================
--  Between sessions (Dec 2026)
--  Standing (standing.js): the party's standing with each Atlas faction, from −5 to +5, plus a nudge up or down for one
--    character; every change is logged with its reason and in-world day. Players see standing only with factions
--    revealed in the Atlas that the DM hasn't hidden. A faction's shops charge 5% less a step above 0 and 5% more a
--    step below, and won't trade at −4 or below (shop_buy, shop_terms); a faction's contract can need a minimum
--    standing (contract_shown). Only the DM changes standing (standing_set), or a downtime result does.
--  The Adventurers' Guild (guild_members): each character's tier, 5 (Novice) to 1 (Legend), and the party leader.
--  Downtime (downtime.js): the DM opens a break of so many days; each character plans what they do with them (craft,
--    train a soft skill, work for coin, research, work for a faction, carouse, recover). A plan holds the player's
--    choices and the result the rules suggest; the DM approves it as it is or changes the result, sends it back with a
--    note, or turns it down. Closing the break applies every approved result at once and moves the calendar on.
--    Crafting or training too long for one break carries on in the next (the same project).
--    A result (downtime_plans.result) can hold:
--      label     what the purse line says          coin   copper in (pay) or out (a cost, negative)
--      need      the days the whole job takes (long jobs: items and skill only land once it's done)
--      items     [{name, qty, notes, ref, q, m, to: 'sheet' | 'stash'}]     skill  {name, ranks}: DM-given ranks
--      standing  [{faction, delta, who: 'party' | 'char'}]                    handout {title, body}: to the player only
--      reveal    [Atlas entry ids]                                             recover {hp, statuses}
-- =====================================================================
-- (money_tx kind 'downtime', for coin a downtime result pays or costs, is in the shops section's list above)

-- ---------- standing ----------
create table if not exists public.faction_standing (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  faction_id  uuid not null references public.atlas(id) on delete cascade,
  standing    int not null default 0 check (standing between -5 and 5),
  tweaks      jsonb not null default '{}'::jsonb check (jsonb_typeof(tweaks) = 'object' and length(tweaks::text) <= 4000),
  hidden      boolean not null default false,
  updated_at  timestamptz not null default now(),
  primary key (campaign_id, faction_id)
);
create table if not exists public.standing_log (
  id           bigint generated always as identity primary key,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  faction_id   uuid not null references public.atlas(id) on delete cascade,
  character_id uuid references public.characters(id) on delete set null,
  delta        int not null,
  after        int not null,
  reason       text check (reason is null or length(reason) <= 200),
  game_day     int,
  by_user      uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists standing_log_campaign_idx on public.standing_log(campaign_id, id desc);

-- a character's standing with a faction (the party's plus their nudge; ch null: the party's), −5 to +5. Internal:
-- players read only the standing rows they may see.
create or replace function public._standing(c uuid, f uuid, ch uuid default null) returns int
language sql stable security definer set search_path = public as $$
  select greatest(-5, least(5, coalesce((select s.standing + case when ch is null then 0 else coalesce((s.tweaks->>(ch::text))::int, 0) end
    from public.faction_standing s where s.campaign_id = c and s.faction_id = f), 0)))
$$;
revoke all on function public._standing(uuid, uuid, uuid) from public, anon, authenticated;
create or replace function public.standing_visible(c uuid, f uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (public.is_member(c)
    and exists (select 1 from public.atlas a where a.id = f and a.revealed)
    and not exists (select 1 from public.faction_standing s where s.campaign_id = c and s.faction_id = f and s.hidden))
$$;
revoke all on function public.standing_visible(uuid, uuid) from public, anon;
grant execute on function public.standing_visible(uuid, uuid) to authenticated;

alter table public.faction_standing enable row level security;
alter table public.standing_log enable row level security;
revoke all on public.faction_standing, public.standing_log from anon, authenticated;
grant select on public.faction_standing, public.standing_log to authenticated;
grant insert, update, delete on public.faction_standing to authenticated;
drop policy if exists "standing: the party sees what's shown" on public.faction_standing;
drop policy if exists "standing: DM keeps it" on public.faction_standing;
drop policy if exists "standing log: the party sees what's shown" on public.standing_log;
create policy "standing: the party sees what's shown" on public.faction_standing for select to authenticated using (public.standing_visible(campaign_id, faction_id));
create policy "standing: DM keeps it" on public.faction_standing for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "standing log: the party sees what's shown" on public.standing_log for select to authenticated using (public.standing_visible(campaign_id, faction_id));

-- move a standing to a new value and log it (ch null: the party's standing; otherwise that character's nudge)
create or replace function public._standing_move(c uuid, f uuid, ch uuid, val int, why text, gday int) returns int
language plpgsql security definer set search_path = public as $$
declare s public.faction_standing; was int; now_ int;
begin
  if not exists (select 1 from public.atlas where id = f and kind = 'faction') then raise exception 'That isn''t a faction in the Atlas'; end if;
  if ch is not null and not exists (select 1 from public.characters where id = ch and campaign_id = c) then raise exception 'That character isn''t in this campaign'; end if;
  insert into public.faction_standing (campaign_id, faction_id) values (c, f) on conflict do nothing;
  select * into s from public.faction_standing where campaign_id = c and faction_id = f for update;
  if ch is null then
    was := s.standing; now_ := greatest(-5, least(5, coalesce(val, 0)));
    update public.faction_standing set standing = now_, updated_at = now() where campaign_id = c and faction_id = f;
  else
    was := coalesce((s.tweaks->>(ch::text))::int, 0); now_ := greatest(-10, least(10, coalesce(val, 0)));
    update public.faction_standing set tweaks = case when now_ = 0 then tweaks - ch::text else tweaks || jsonb_build_object(ch::text, now_) end,
      updated_at = now() where campaign_id = c and faction_id = f;
  end if;
  if now_ <> was then
    insert into public.standing_log (campaign_id, faction_id, character_id, delta, after, reason, game_day)
    values (c, f, ch, now_ - was, public._standing(c, f, ch), nullif(left(trim(coalesce(why, '')), 200), ''),
      coalesce(gday, (select day from public.campaign_calendar where campaign_id = c)));
  end if;
  return public._standing(c, f, ch);
end $$;
revoke all on function public._standing_move(uuid, uuid, uuid, int, text, int) from public, anon, authenticated;
create or replace function public.standing_set(c uuid, f uuid, val int, ch uuid default null, why text default null, gday int default null) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the DM can change standing'; end if;
  return public._standing_move(c, f, ch, val, why, gday);
end $$;
revoke all on function public.standing_set(uuid, uuid, int, uuid, text, int) from public, anon;
grant execute on function public.standing_set(uuid, uuid, int, uuid, text, int) to authenticated;

-- what a shop charges this character: the % of the shelf price, and whether it trades with them at all
create or replace function public.shop_terms(sh uuid, ch uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.shops; sd int := 0;
begin
  select * into s from public.shops where id = sh;
  if not found then raise exception 'That shop isn''t there any more'; end if;
  if not (public.is_admin() or (s.open and public.is_member(s.campaign_id) and exists (select 1 from public.characters where id = ch and owner_id = auth.uid()))) then
    raise exception 'That shop isn''t open to you';
  end if;
  if s.faction_id is not null then sd := public._standing(s.campaign_id, s.faction_id, ch); end if;
  return jsonb_build_object('pct', 100 - 5 * sd, 'refuse', sd <= -4);
end $$;
revoke all on function public.shop_terms(uuid, uuid) from public, anon;
grant execute on function public.shop_terms(uuid, uuid) to authenticated;

-- ---------- the Adventurers' Guild ----------
create table if not exists public.guild_members (
  character_id uuid primary key references public.characters(id) on delete cascade,
  tier         int not null default 5 check (tier between 1 and 5),
  leader       boolean not null default false,
  extra        jsonb not null default '{}'::jsonb check (jsonb_typeof(extra) = 'object' and length(extra::text) <= 2000),
  note         text check (note is null or length(note) <= 300),
  updated_at   timestamptz not null default now()
);
alter table public.guild_members enable row level security;
revoke all on public.guild_members from anon, authenticated;
grant select on public.guild_members to authenticated;
drop policy if exists "guild: the party sees it" on public.guild_members;
create policy "guild: the party sees it" on public.guild_members for select to authenticated using (public.play_visible(character_id));
-- the DM sets a character's tier, contracts done before the site counted them (extra: {"5": 3, "4": 12, "led4": 2}),
-- and whether they're the party's leader (one per campaign)
create or replace function public.guild_set(ch uuid, t int, lead boolean default false, ext jsonb default '{}'::jsonb, nt text default null) returns void
language plpgsql security definer set search_path = public as $$
declare camp uuid;
begin
  if not public.is_admin() then raise exception 'Only the DM can set guild tiers'; end if;
  select campaign_id into camp from public.characters where id = ch;
  if not found then raise exception 'That character has gone'; end if;
  if ext is null or jsonb_typeof(ext) <> 'object' then ext := '{}'::jsonb; end if;
  if coalesce(lead, false) and camp is not null then
    update public.guild_members g set leader = false from public.characters c where c.id = g.character_id and c.campaign_id = camp and g.character_id <> ch;
  end if;
  insert into public.guild_members (character_id, tier, leader, extra, note, updated_at)
  values (ch, greatest(1, least(5, coalesce(t, 5))), coalesce(lead, false), ext, nullif(left(trim(coalesce(nt, '')), 300), ''), now())
  on conflict (character_id) do update set tier = excluded.tier, leader = excluded.leader, extra = excluded.extra, note = excluded.note, updated_at = now();
end $$;
revoke all on function public.guild_set(uuid, int, boolean, jsonb, text) from public, anon;
grant execute on function public.guild_set(uuid, int, boolean, jsonb, text) to authenticated;
-- leaving the guild (the DM)
create or replace function public.guild_remove(ch uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the DM can do that'; end if;
  delete from public.guild_members where character_id = ch;
end $$;
revoke all on function public.guild_remove(uuid) from public, anon;
grant execute on function public.guild_remove(uuid) to authenticated;

-- ---------- downtime ----------
create table if not exists public.downtime_breaks (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  days        int not null check (days between 1 and 365),
  start_day   int check (start_day is null or start_day between 0 and 100000000),
  title       text check (title is null or length(title) <= 120),
  note        text check (note is null or length(note) <= 2000),
  status      text not null default 'open' check (status in ('open', 'closed')),
  summary     jsonb check (summary is null or (jsonb_typeof(summary) = 'object' and length(summary::text) <= 20000)),
  created_at  timestamptz not null default now(),
  closed_at   timestamptz
);
create unique index if not exists downtime_breaks_one_open on public.downtime_breaks(campaign_id) where status = 'open';
create table if not exists public.downtime_plans (
  id           uuid primary key default gen_random_uuid(),
  break_id     uuid not null references public.downtime_breaks(id) on delete cascade,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  kind         text not null check (kind in ('craft', 'train', 'work', 'research', 'faction', 'carouse', 'recover')),
  days         numeric(6,2) not null check (days > 0 and days <= 365),
  plan         jsonb not null default '{}'::jsonb check (jsonb_typeof(plan) = 'object' and length(plan::text) <= 6000),
  result       jsonb not null default '{}'::jsonb check (jsonb_typeof(result) = 'object' and length(result::text) <= 20000),
  project      uuid not null default gen_random_uuid(),
  before_days  numeric(7,2) not null default 0 check (before_days >= 0),
  status       text not null default 'pending' check (status in ('pending', 'returned', 'declined', 'approved', 'done', 'carried', 'short', 'dropped')),
  dm_note      text check (dm_note is null or length(dm_note) <= 600),
  outcome      text check (outcome is null or length(outcome) <= 600),
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists downtime_plans_break_idx on public.downtime_plans(break_id);
create index if not exists downtime_plans_char_idx on public.downtime_plans(character_id, created_at desc);
alter table public.downtime_breaks enable row level security;
alter table public.downtime_plans enable row level security;
revoke all on public.downtime_breaks, public.downtime_plans from anon, authenticated;
grant select, update, delete on public.downtime_breaks to authenticated;
grant select, delete on public.downtime_plans to authenticated;
drop policy if exists "breaks: the party sees them" on public.downtime_breaks;
drop policy if exists "breaks: DM changes them" on public.downtime_breaks;
drop policy if exists "breaks: DM cancels them" on public.downtime_breaks;
drop policy if exists "plans: the player and the DM" on public.downtime_plans;
drop policy if exists "plans: the player takes back an open one" on public.downtime_plans;
create policy "breaks: the party sees them" on public.downtime_breaks for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "breaks: DM changes them" on public.downtime_breaks for update to authenticated using (public.is_admin() and status = 'open') with check (public.is_admin() and status = 'open');
create policy "breaks: DM cancels them" on public.downtime_breaks for delete to authenticated using (public.is_admin() and status = 'open');
create policy "plans: the player and the DM" on public.downtime_plans for select to authenticated using (public.is_admin() or public.owns_character(character_id));
create policy "plans: the player takes back an open one" on public.downtime_plans for delete to authenticated
  using (public.is_admin() or (public.owns_character(character_id) and status in ('pending', 'returned', 'declined')));

-- the DM opens a break: so many days from today's in-world date. The players hear about it.
create or replace function public.downtime_open(c uuid, d int, t text default null, n text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare bid uuid;
begin
  if not public.is_admin() then raise exception 'Only the DM can open a break'; end if;
  if coalesce(d, 0) < 1 or d > 365 then raise exception 'A break is 1 to 365 days'; end if;
  if exists (select 1 from public.downtime_breaks where campaign_id = c and status = 'open') then raise exception 'A break is already open: close it first'; end if;
  insert into public.downtime_breaks (campaign_id, days, start_day, title, note)
  values (c, d, (select day from public.campaign_calendar where campaign_id = c), nullif(left(trim(coalesce(t, '')), 120), ''), nullif(left(trim(coalesce(n, '')), 2000), ''))
  returning id into bid;
  perform public.notify((select array_agg(user_id) from public.campaign_members where campaign_id = c), 'downtime',
    'Downtime', format('%s day%s to plan before the next session', d, case when d = 1 then '' else 's' end), '#tab=down');
  return bid;
exception when unique_violation then raise exception 'A break is already open: close it first';
end $$;
revoke all on function public.downtime_open(uuid, int, text, text) from public, anon;
grant execute on function public.downtime_open(uuid, int, text, text) to authenticated;

-- write or rewrite a plan. A player's goes to the DM (and can't carry standing, handouts or Atlas reveals: the DM adds
-- those); the DM's are approved as they're written. proj: carry on with a long job from an earlier break.
create or replace function public.downtime_plan_save(pid uuid, brk uuid, ch uuid, k text, d numeric, p jsonb, r jsonb, proj uuid default null) returns public.downtime_plans
language plpgsql security definer set search_path = public as $$
declare b public.downtime_breaks; x public.downtime_plans; adm boolean := public.is_admin(); used numeric; done_before numeric := 0;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into b from public.downtime_breaks where id = brk;
  if not found or b.status <> 'open' then raise exception 'That break has closed'; end if;
  if not exists (select 1 from public.characters where id = ch and campaign_id = b.campaign_id and (owner_id = auth.uid() or adm)) then
    raise exception 'That character isn''t yours, or isn''t in this campaign';
  end if;
  if k not in ('craft', 'train', 'work', 'research', 'faction', 'carouse', 'recover') then raise exception 'Pick what they''ll do'; end if;
  d := round(coalesce(d, 0), 2);
  if d <= 0 then raise exception 'Say how many days'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then p := '{}'::jsonb; end if;
  if r is null or jsonb_typeof(r) <> 'object' then r := '{}'::jsonb; end if;
  if not adm then r := r - 'standing' - 'reveal' - 'handout'; end if;
  if length(p::text) > 6000 or length(r::text) > 20000 then raise exception 'That plan is too long'; end if;
  select coalesce(sum(days), 0) into used from public.downtime_plans
   where break_id = brk and character_id = ch and id is distinct from pid and status not in ('declined', 'dropped');
  if used + d > b.days then raise exception 'That''s more than the break''s % days (% already planned)', b.days, trim(trailing '.' from trim(trailing '0' from used::text)); end if;
  if pid is null then
    if proj is not null then
      -- a long job waits to be carried on while it has an unfinished part and nothing newer is planned or done
      if not exists (select 1 from public.downtime_plans where project = proj and character_id = ch and status = 'carried')
         or exists (select 1 from public.downtime_plans where project = proj and status in ('pending', 'returned', 'approved', 'short', 'done')) then
        raise exception 'That job isn''t waiting to be carried on';
      end if;
      select coalesce(sum(days), 0) into done_before from public.downtime_plans where project = proj and status = 'carried';
    end if;
    insert into public.downtime_plans (break_id, campaign_id, character_id, kind, days, plan, result, project, before_days, status)
    values (brk, b.campaign_id, ch, k, d, p, r, coalesce(proj, gen_random_uuid()), done_before, case when adm then 'approved' else 'pending' end)
    returning * into x;
    return x;
  end if;
  select * into x from public.downtime_plans where id = pid for update;
  if not found then raise exception 'That plan has gone'; end if;
  if x.break_id <> brk or x.character_id <> ch then raise exception 'That plan belongs to another break or character'; end if;
  if not adm and x.status not in ('pending', 'returned') then raise exception 'Your DM has answered this one; ask them to change it'; end if;
  update public.downtime_plans set kind = k, days = d, plan = p, result = case when adm then r else r || coalesce((select jsonb_object_agg(key, value) from jsonb_each(x.result) where key in ('standing', 'reveal', 'handout')), '{}'::jsonb) end,
    status = case when adm then x.status else 'pending' end, updated_at = now()
   where id = pid returning * into x;
  return x;
end $$;
revoke all on function public.downtime_plan_save(uuid, uuid, uuid, text, numeric, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.downtime_plan_save(uuid, uuid, uuid, text, numeric, jsonb, jsonb, uuid) to authenticated;

-- the DM answers a plan: approve (with the result changed, if r is given), send back with a note, turn down, or undo
create or replace function public.downtime_review(pid uuid, verdict text, r jsonb default null, note text default null) returns public.downtime_plans
language plpgsql security definer set search_path = public as $$
declare x public.downtime_plans; who uuid;
begin
  if not public.is_admin() then raise exception 'Only the DM can do that'; end if;
  if verdict not in ('approve', 'return', 'decline', 'pending') then raise exception 'Approve, send back or turn down'; end if;
  select * into x from public.downtime_plans where id = pid for update;
  if not found then raise exception 'That plan has gone'; end if;
  if not exists (select 1 from public.downtime_breaks where id = x.break_id and status = 'open') then raise exception 'That break has closed'; end if;
  if x.status not in ('pending', 'returned', 'approved', 'declined') then raise exception 'That plan is already %', x.status; end if;
  if r is not null and (jsonb_typeof(r) <> 'object' or length(r::text) > 20000) then raise exception 'That result is too long'; end if;
  update public.downtime_plans set result = coalesce(r, result),
    status = case verdict when 'approve' then 'approved' when 'return' then 'returned' when 'decline' then 'declined' else 'pending' end,
    dm_note = case when verdict in ('return', 'decline') then nullif(left(trim(coalesce(note, '')), 600), '') else null end, updated_at = now()
   where id = pid returning * into x;
  if verdict in ('return', 'decline') then
    select owner_id into who from public.characters where id = x.character_id;
    perform public.notify(array[who], 'downtime', 'Downtime', case when verdict = 'return' then 'Your DM sent a plan back with a note' else 'Your DM turned a plan down' end, '#tab=down');
  end if;
  return x;
end $$;
revoke all on function public.downtime_review(uuid, text, jsonb, text) from public, anon;
grant execute on function public.downtime_review(uuid, text, jsonb, text) to authenticated;

-- a player gives up a long job that was waiting to be carried on (or the DM does)
create or replace function public.downtime_drop(proj uuid) returns void
language plpgsql security definer set search_path = public as $$
declare x public.downtime_plans;
begin
  select * into x from public.downtime_plans where project = proj and status = 'carried' limit 1;
  if not found or exists (select 1 from public.downtime_plans where project = proj and status in ('pending', 'returned', 'approved', 'short', 'done')) then
    raise exception 'That job isn''t waiting any more';
  end if;
  if not (public.is_admin() or public.owns_character(x.character_id)) then raise exception 'That isn''t your character''s'; end if;
  update public.downtime_plans set status = 'dropped', updated_at = now() where project = proj and status = 'carried';
end $$;
revoke all on function public.downtime_drop(uuid) from public, anon;
grant execute on function public.downtime_drop(uuid) to authenticated;

-- a soft skill rank from the DM (character_grants.data.skills), as the character sheet keeps them
create or replace function public._grant_rank(ch uuid, sk text, n int) returns void
language plpgsql security definer set search_path = public as $$
declare g jsonb; arr jsonb; i int;
begin
  sk := left(trim(coalesce(sk, '')), 80);
  if sk = '' or coalesce(n, 0) = 0 then return; end if;
  insert into public.character_grants (character_id, data, updated_by) values (ch, '{}'::jsonb, auth.uid()) on conflict do nothing;
  select data into g from public.character_grants where character_id = ch for update;
  arr := case when jsonb_typeof(g->'skills') = 'array' then g->'skills' else '[]'::jsonb end;
  select e.i - 1 into i from jsonb_array_elements(arr) with ordinality as e(v, i) where lower(e.v->>'name') = lower(sk) limit 1;
  if i is null then
    arr := arr || jsonb_build_array(jsonb_build_object('id', substr(md5(random()::text), 1, 7), 'name', sk, 'ranks', greatest(1, least(5, n))));
  else
    arr := jsonb_set(arr, array[i::text, 'ranks'], to_jsonb(greatest(1, least(5, coalesce((arr->i->>'ranks')::int, 0) + n))));
  end if;
  update public.character_grants set data = jsonb_set(data, '{skills}', arr), updated_at = now(), updated_by = auth.uid() where character_id = ch;
end $$;
revoke all on function public._grant_rank(uuid, text, int) from public, anon, authenticated;

-- apply one approved plan's result. Returns 'done', 'carried' (a long job, not finished yet), 'short' (the purse can't
-- pay its cost: nothing happens) or 'gone' (the character has left the campaign).
create or replace function public._downtime_apply(x public.downtime_plans, gday int) returns text
language plpgsql security definer set search_path = public as $$
declare r jsonb := x.result; coin bigint; bal bigint; who uuid; fin boolean; it jsonb; st jsonb; nm text; nt text; sid uuid; q int;
  bits text[] := '{}'; d jsonb; f uuid;
begin
  select owner_id into who from public.characters where id = x.character_id and campaign_id = x.campaign_id;
  if not found then
    update public.downtime_plans set status = 'declined', outcome = 'The character had left the campaign', updated_at = now() where id = x.id;
    return 'gone';
  end if;
  coin := coalesce(case when jsonb_typeof(r->'coin') = 'number' then round((r->>'coin')::numeric)::bigint end, 0);
  perform public._money_lock(x.campaign_id);
  bal := public._money_balance(x.campaign_id, x.character_id);
  if coin < 0 and bal + coin < 0 then
    update public.downtime_plans set status = 'short', outcome = format('Not enough coin: it costs %s and the purse has %s', public._money_fmt(-coin), public._money_fmt(bal)), updated_at = now() where id = x.id;
    return 'short';
  end if;
  if coin <> 0 then
    insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason)
    values (x.campaign_id, x.character_id, coin, 'downtime', left(coalesce(nullif(r->>'label', ''), 'Downtime'), 200));
    bits := array_append(bits, (case when coin > 0 then '+' else '−' end || public._money_fmt(abs(coin))));
  end if;
  fin := r->>'need' is null or x.before_days + x.days >= coalesce((r->>'need')::numeric, 0);
  if fin then
    for it in select v from jsonb_array_elements(case when jsonb_typeof(r->'items') = 'array' then r->'items' else '[]'::jsonb end) as e(v) loop
      nm := left(trim(coalesce(it->>'name', '')), 120);
      continue when nm = '';
      q := greatest(1, least(100000, coalesce((it->>'qty')::int, 1)));
      if it->>'to' = 'stash' then
        nt := nullif(left(trim(coalesce(it->>'notes', '')), 200), '');
        select s.id into sid from public.stash s where s.campaign_id = x.campaign_id and lower(s.name) = lower(nm) and coalesce(s.notes, '') = coalesce(nt, '') limit 1;
        if sid is null then insert into public.stash (campaign_id, name, qty, notes) values (x.campaign_id, nm, q, nt);
        else update public.stash s set qty = s.qty + q, updated_at = now() where s.id = sid; end if;
        insert into public.stash_log (campaign_id, item, qty, character_id, reason) values (x.campaign_id, nm, q, x.character_id, 'Made in downtime');
        bits := array_append(bits, format('%s%s to the stash', case when q > 1 then q || ' × ' else '' end, nm));
      else
        perform public._sheet_inbox(x.character_id, jsonb_strip_nulls((it - 'to') || jsonb_build_object('name', nm, 'qty', q, 'from', coalesce(nullif(it->>'from', ''), 'downtime'))));
        bits := array_append(bits, format('%s%s on the sheet', case when q > 1 then q || ' × ' else '' end, nm));
      end if;
    end loop;
    if jsonb_typeof(r->'skill') = 'object' and coalesce(r->'skill'->>'name', '') <> '' then
      perform public._grant_rank(x.character_id, r->'skill'->>'name', coalesce((r->'skill'->>'ranks')::int, 1));
      bits := array_append(bits, format('+%s rank in %s', coalesce((r->'skill'->>'ranks')::int, 1), r->'skill'->>'name'));
    end if;
  end if;
  for st in select v from jsonb_array_elements(case when jsonb_typeof(r->'standing') = 'array' then r->'standing' else '[]'::jsonb end) as e(v) loop
    begin f := (st->>'faction')::uuid; exception when others then f := null; end;
    continue when f is null or coalesce((st->>'delta')::int, 0) = 0;
    if st->>'who' = 'char' then
      perform public._standing_move(x.campaign_id, f, x.character_id,
        coalesce((select (s.tweaks->>(x.character_id::text))::int from public.faction_standing s where s.campaign_id = x.campaign_id and s.faction_id = f), 0) + (st->>'delta')::int,
        left('Downtime: ' || coalesce(nullif(r->>'label', ''), x.kind), 200), gday);
    else
      perform public._standing_move(x.campaign_id, f, null,
        coalesce((select s.standing from public.faction_standing s where s.campaign_id = x.campaign_id and s.faction_id = f), 0) + (st->>'delta')::int,
        left('Downtime: ' || coalesce(nullif(r->>'label', ''), x.kind), 200), gday);
    end if;
    bits := array_append(bits, 'standing');
  end loop;
  if jsonb_typeof(r->'handout') = 'object' and coalesce(trim(r->'handout'->>'title'), '') <> '' then
    insert into public.handouts (campaign_id, title, body, shown, shown_at, to_users)
    values (x.campaign_id, left(trim(r->'handout'->>'title'), 120), nullif(left(coalesce(r->'handout'->>'body', ''), 5000), ''), true, now(), array[who]);
    bits := array_append(bits, 'a handout');
  end if;
  if jsonb_typeof(r->'reveal') = 'array' then
    update public.atlas a set revealed = true where not a.revealed and a.id::text in (select jsonb_array_elements_text(r->'reveal'));
    if found then bits := array_append(bits, 'Atlas entries revealed'); end if;
  end if;
  if jsonb_typeof(r->'recover') = 'object' and (coalesce((r->'recover'->>'hp')::boolean, false) or coalesce((r->'recover'->>'statuses')::boolean, false)) then
    insert into public.character_play (character_id) values (x.character_id) on conflict do nothing;
    select data into d from public.character_play where character_id = x.character_id for update;
    if coalesce((r->'recover'->>'statuses')::boolean, false) then d := d || jsonb_build_object('statuses', '{}'::jsonb); end if;
    if coalesce((r->'recover'->>'hp')::boolean, false) and (d->>'max') is not null then d := d || jsonb_build_object('hp', (d->>'max')::int); end if;
    update public.character_play set data = d, updated_by = auth.uid(), updated_at = now() where character_id = x.character_id;
    bits := array_append(bits, 'rested');
  end if;
  update public.downtime_plans set status = case when fin then 'done' else 'carried' end,
    outcome = left(case when fin then '' else format('%s of %s days done. ', x.before_days + x.days, r->>'need') end || coalesce(array_to_string(bits, ', '), ''), 600),
    updated_at = now() where id = x.id;
  return case when fin then 'done' else 'carried' end;
end $$;
revoke all on function public._downtime_apply(public.downtime_plans, int) from public, anon, authenticated;

-- the DM closes a break: every approved plan lands, plans still waiting are left out, and the calendar moves on
create or replace function public.downtime_close(brk uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.downtime_breaks; x public.downtime_plans; res text; cal public.campaign_calendar; lg jsonb;
  n_done int := 0; n_carried int := 0; n_short int := 0; n_left int := 0; gday int; sm jsonb;
begin
  if not public.is_admin() then raise exception 'Only the DM can close a break'; end if;
  select * into b from public.downtime_breaks where id = brk for update;
  if not found or b.status <> 'open' then raise exception 'That break has already closed'; end if;
  gday := case when b.start_day is null then null else b.start_day + b.days end;
  for x in select * from public.downtime_plans where break_id = brk and status = 'approved' order by created_at loop
    res := public._downtime_apply(x, gday);
    if res = 'done' then n_done := n_done + 1; elsif res = 'carried' then n_carried := n_carried + 1; elsif res = 'short' then n_short := n_short + 1; end if;
  end loop;
  update public.downtime_plans set status = 'declined', outcome = 'Left out: not answered before the break closed', updated_at = now()
   where break_id = brk and status in ('pending', 'returned');
  get diagnostics n_left = row_count;
  select * into cal from public.campaign_calendar where campaign_id = b.campaign_id for update;
  if found then
    lg := cal.log || jsonb_build_array(jsonb_build_object('day', cal.day + b.days, 'text', left(format('%s day%s of downtime%s', b.days, case when b.days = 1 then '' else 's' end,
      coalesce(': ' || b.title, '')), 200)));
    while jsonb_array_length(lg) > 200 loop lg := lg - 0; end loop;
    update public.campaign_calendar set day = day + b.days, log = lg, updated_at = now() where campaign_id = b.campaign_id;
  end if;
  sm := jsonb_build_object('done', n_done, 'carried', n_carried, 'short', n_short, 'left', n_left, 'days', b.days,
    'from', b.start_day, 'to', case when cal.campaign_id is null then null else cal.day + b.days end);
  update public.downtime_breaks set status = 'closed', closed_at = now(), summary = sm where id = brk;
  return sm;
end $$;
revoke all on function public.downtime_close(uuid) from public, anon;
grant execute on function public.downtime_close(uuid) to authenticated;
-- a plan that was short of coin can be tried again once the purse has enough (the DM, after the break)
create or replace function public.downtime_retry(pid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare x public.downtime_plans; b public.downtime_breaks;
begin
  if not public.is_admin() then raise exception 'Only the DM can do that'; end if;
  select * into x from public.downtime_plans where id = pid for update;
  if not found or x.status <> 'short' then raise exception 'That plan isn''t waiting on coin'; end if;
  select * into b from public.downtime_breaks where id = x.break_id;
  return public._downtime_apply(x, case when b.start_day is null then null else b.start_day + b.days end);
end $$;
revoke all on function public.downtime_retry(uuid) from public, anon;
grant execute on function public.downtime_retry(uuid) to authenticated;

-- =====================================================================
--  The Legendary forge: legendary gear and artifacts the DM makes and gives to characters
--  The whole item (hidden abilities and DM notes included) is only readable by the DM. The character
--  holding it gets it through legend_held(), which leaves out every part above the item's stage and
--  every hidden part the DM hasn't revealed. Binding an item uses the character's I.M.P.
-- =====================================================================
create table if not exists public.legend_sets (
  id         uuid primary key default gen_random_uuid(),
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and length(data::text) <= 100000),
  revealed   text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.legend_items (
  id         uuid primary key default gen_random_uuid(),
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and length(data::text) <= 100000),
  set_id     uuid references public.legend_sets(id) on delete set null,
  holder     uuid references public.characters(id) on delete set null,
  stage      int not null default 0 check (stage between 0 and 9),
  revealed   text[] not null default '{}',
  bound      boolean not null default false,
  state      jsonb not null default '{}'::jsonb check (jsonb_typeof(state) = 'object' and length(state::text) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists legend_items_holder_idx on public.legend_items(holder);
drop trigger if exists legend_items_touch on public.legend_items;
create trigger legend_items_touch before update on public.legend_items for each row execute function public.touch_updated_at();
drop trigger if exists legend_sets_touch on public.legend_sets;
create trigger legend_sets_touch before update on public.legend_sets for each row execute function public.touch_updated_at();
alter table public.legend_items enable row level security;
alter table public.legend_sets enable row level security;
revoke all on public.legend_items, public.legend_sets from anon;
grant select, insert, update, delete on public.legend_items, public.legend_sets to authenticated;
drop policy if exists "legend items: DM only" on public.legend_items;
drop policy if exists "legend sets: DM only" on public.legend_sets;
create policy "legend items: DM only" on public.legend_items for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "legend sets: DM only" on public.legend_sets for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- the parts of an item (or set) a player may see: nothing above its stage, nothing hidden unless revealed, no DM notes
create or replace function public._legend_strip(d jsonb, stg int, rev text[]) returns jsonb
language plpgsql immutable set search_path = public as $$
declare k text; arr jsonb; out jsonb := d - 'dm';
begin
  foreach k in array array['mods', 'riders', 'abilities', 'spells', 'drawbacks', 'pools', 'forms'] loop
    if jsonb_typeof(d->k) = 'array' then
      select coalesce(jsonb_agg(x - 'dm'), '[]'::jsonb) into arr from jsonb_array_elements(d->k) x
       where coalesce((x->>'stage')::int, 0) <= stg
         and (coalesce((x->>'hidden')::boolean, false) = false or (x->>'id') = any(rev));
      out := jsonb_set(out, array[k], arr);
    end if;
  end loop;
  if jsonb_typeof(d->'will') = 'object' and coalesce((d->'will'->>'hidden')::boolean, false) and not ('will' = any(rev)) then
    out := out - 'will';
  end if;
  if jsonb_typeof(d->'stages') = 'array' then
    -- the names of stages still to come stay secret
    select coalesce(jsonb_agg(s), '[]'::jsonb) into arr from jsonb_array_elements(d->'stages') with ordinality as t(s, n) where n - 1 <= stg;
    out := jsonb_set(out, '{stages}', arr);
  end if;
  return out;
end $$;
revoke all on function public._legend_strip(jsonb, int, text[]) from public, anon, authenticated;

-- what a character holds, as its player may see it (the DM sees the same view, to check what the player gets)
create or replace function public.legend_held(ch uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not (public.is_admin() or exists (select 1 from public.characters where id = ch and owner_id = auth.uid())) then
    return '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'stage', i.stage, 'bound', i.bound,
      'refuses', coalesce((i.state->>'refuses')::boolean, false), 'note', i.state->>'note',
      'data', public._legend_strip(i.data, i.stage, i.revealed),
      'set', case when s.id is null then null else jsonb_build_object('id', s.id, 'data', public._legend_strip(s.data, 9, s.revealed)) end)
    order by i.created_at), '[]'::jsonb) into res
    from public.legend_items i left join public.legend_sets s on s.id = i.set_id
   where i.holder = ch;
  return res;
end $$;
revoke all on function public.legend_held(uuid) from public, anon;
grant execute on function public.legend_held(uuid) to authenticated;

-- the DM gives an item to a character: it waits on their sheet like things from the stash
create or replace function public.legend_give(item uuid, ch uuid) returns void
language plpgsql security definer set search_path = public as $$
declare i public.legend_items;
begin
  if not public.is_admin() then raise exception 'Only the DM can give legendary items'; end if;
  select * into i from public.legend_items where id = item for update;
  if not found then raise exception 'That item doesn''t exist any more'; end if;
  if not exists (select 1 from public.characters where id = ch) then raise exception 'That character doesn''t exist any more'; end if;
  update public.legend_items set holder = ch, bound = false, state = '{}'::jsonb where id = item;
  perform public._sheet_inbox(ch, jsonb_strip_nulls(jsonb_build_object('name', coalesce(nullif(i.data->>'name', ''), 'Legendary item'), 'qty', 1,
    'leg', item, 'ref', nullif(i.data->'base'->>'ref', ''), 'from', 'the DM', 'notes', '',
    'q', case when i.data->>'tier' = 'artifact' then 'Artifact' else 'Legendary' end,
    -- a weapon or armour of the DM's own (not from the item list) brings its numbers
    'g', case when coalesce(i.data->'base'->>'ref', '') = '' and i.data->'base'->>'kind' in ('weapon', 'armour') then (i.data->'base') - 'ref' end)));
end $$;
revoke all on function public.legend_give(uuid, uuid) from public, anon;
grant execute on function public.legend_give(uuid, uuid) to authenticated;

-- each race's I.M.P., from content/races.md (a Prime takes its base race's). If you change a race's I.M.P. there, change it
-- here too. A race not listed (Half Blood takes its former race's; one added later) counts as the highest any race has, 5.
create or replace function public._race_imp(rid text, former text default null) returns int
language sql immutable set search_path = public as $$
  select coalesce(('{"race/human":2,"race/dwarf":1,"race/high-elf":4,"race/half-elf":3,"race/orc":3,"race/half-orc":2,"race/goblin":3,"race/half-elemental":4,"race/cat-folk":1,"race/reptile-people":2,"race/dragonkin":3,"race/ratmen":1,"race/demonborn":3,"race/dweller":1,"race/lost":3,"race/slimefolk":2,"race/forsaken":3,"race/fallen":2,"race/wood-elf":3,"race/siren-spawn":3,"race/gnome-dark-variant":2,"race/ashen":3,"race/echoforged":4,"race/mosskin":1,"race/tideborn":3,"race/dreamstrider":5,"race/cinderfray":3,"race/huskling":5,"race/galeborn":3,"race/rimeblood":2,"race/hollow-veil":4,"race/verdant-warden":1,"race/luminkin":4,"race/pebblekin":1,"race/tideripples":3,"race/hearthlings":2,"race/dapplehooves":1,"race/bloomsprites":3,"race/mistweavers":4,"race/duskpaws":2,"race/clockwork-cherubs":3,"race/parchmentkin":5,"race/oracleborn":5,"race/gorgonblood":2,"race/aesirkin":1,"race/fablehoof":3,"race/chimera-touched":2,"race/rookborn":3,"race/chrysalid":3,"race/bayborn":2,"race/hibernal":1,"race/deepmaw":4,"race/human-prime":2,"race/dwarf-prime":1,"race/high-elf-primal":4,"race/half-elf-prime":3,"race/orc-prime":3,"race/half-orc-prime":2,"race/goblin-prime":3,"race/half-elemental-prime":4,"race/cat-folk-prime":1,"race/reptile-people-prime":2,"race/dragonkin-prime":3,"race/ratmen-prime":1,"race/demonborn-prime":3,"race/dweller-prime":1,"race/lost-prime":3,"race/slimefolk-prime":2,"race/forsaken-prime":3,"race/fallen-prime":2,"race/wood-elf-prime":3,"race/siren-spawn-prime":3,"race/dark-gnome-prime":2,"race/ashen-prime":3,"race/echoforged-prime":4,"race/mosskin-prime":1,"race/tideborn-prime":3,"race/dreamstrider-prime":5,"race/cinderfray-prime":3,"race/huskling-prime":5,"race/galeborn-prime":3,"race/rimeblood-prime":2,"race/hollow-veil-prime":4,"race/verdant-warden-prime":1,"race/luminkin-prime":4,"race/pebblekin-prime":1,"race/tideripples-prime":3,"race/hearthlings-prime":2,"race/dapplehooves-prime":1,"race/bloomsprites-prime":3,"race/mistweavers-prime":4,"race/duskpaws-prime":2,"race/clockwork-cherubs-prime":3,"race/parchmentkin-prime":5,"race/oracleborn-prime":5,"race/gorgonblood-prime":2,"race/aesirkin-prime":1,"race/fablehoof-prime":3,"race/chimera-touched-prime":2,"race/rookborn-prime":3,"race/chrysalid-prime":3,"race/bayborn-prime":2,"race/hibernal-prime":1,"race/deepmaw-prime":4}'::jsonb ->> rid)::int, ('{"race/human":2,"race/dwarf":1,"race/high-elf":4,"race/half-elf":3,"race/orc":3,"race/half-orc":2,"race/goblin":3,"race/half-elemental":4,"race/cat-folk":1,"race/reptile-people":2,"race/dragonkin":3,"race/ratmen":1,"race/demonborn":3,"race/dweller":1,"race/lost":3,"race/slimefolk":2,"race/forsaken":3,"race/fallen":2,"race/wood-elf":3,"race/siren-spawn":3,"race/gnome-dark-variant":2,"race/ashen":3,"race/echoforged":4,"race/mosskin":1,"race/tideborn":3,"race/dreamstrider":5,"race/cinderfray":3,"race/huskling":5,"race/galeborn":3,"race/rimeblood":2,"race/hollow-veil":4,"race/verdant-warden":1,"race/luminkin":4,"race/pebblekin":1,"race/tideripples":3,"race/hearthlings":2,"race/dapplehooves":1,"race/bloomsprites":3,"race/mistweavers":4,"race/duskpaws":2,"race/clockwork-cherubs":3,"race/parchmentkin":5,"race/oracleborn":5,"race/gorgonblood":2,"race/aesirkin":1,"race/fablehoof":3,"race/chimera-touched":2,"race/rookborn":3,"race/chrysalid":3,"race/bayborn":2,"race/hibernal":1,"race/deepmaw":4,"race/human-prime":2,"race/dwarf-prime":1,"race/high-elf-primal":4,"race/half-elf-prime":3,"race/orc-prime":3,"race/half-orc-prime":2,"race/goblin-prime":3,"race/half-elemental-prime":4,"race/cat-folk-prime":1,"race/reptile-people-prime":2,"race/dragonkin-prime":3,"race/ratmen-prime":1,"race/demonborn-prime":3,"race/dweller-prime":1,"race/lost-prime":3,"race/slimefolk-prime":2,"race/forsaken-prime":3,"race/fallen-prime":2,"race/wood-elf-prime":3,"race/siren-spawn-prime":3,"race/dark-gnome-prime":2,"race/ashen-prime":3,"race/echoforged-prime":4,"race/mosskin-prime":1,"race/tideborn-prime":3,"race/dreamstrider-prime":5,"race/cinderfray-prime":3,"race/huskling-prime":5,"race/galeborn-prime":3,"race/rimeblood-prime":2,"race/hollow-veil-prime":4,"race/verdant-warden-prime":1,"race/luminkin-prime":4,"race/pebblekin-prime":1,"race/tideripples-prime":3,"race/hearthlings-prime":2,"race/dapplehooves-prime":1,"race/bloomsprites-prime":3,"race/mistweavers-prime":4,"race/duskpaws-prime":2,"race/clockwork-cherubs-prime":3,"race/parchmentkin-prime":5,"race/oracleborn-prime":5,"race/gorgonblood-prime":2,"race/aesirkin-prime":1,"race/fablehoof-prime":3,"race/chimera-touched-prime":2,"race/rookborn-prime":3,"race/chrysalid-prime":3,"race/bayborn-prime":2,"race/hibernal-prime":1,"race/deepmaw-prime":4}'::jsonb ->> former)::int, 5)
$$;
revoke all on function public._race_imp(text, text) from public, anon, authenticated;

-- bind or unbind an item. Bound items count against the character's I.M.P.: the race's, plus what the DM gives
-- (character_grants), plus what their other bound items add, from 0 to 10. The server works this out itself; the
-- number the sheet sends can only lower it (the sheet also knows what's equipped). An item bound to one wielder can't
-- be let go of except by the DM.
create or replace function public.legend_bind(item uuid, on_ boolean, imp int default 0) returns void
language plpgsql security definer set search_path = public as $$
declare i public.legend_items; used int; cost int; c public.characters; lim int; bonus int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into i from public.legend_items where id = item for update;
  if not found or i.holder is null then raise exception 'That item isn''t yours'; end if;
  if not (public.is_admin() or exists (select 1 from public.characters where id = i.holder and owner_id = auth.uid())) then
    raise exception 'That item isn''t yours';
  end if;
  if on_ then
    if not i.bound and not public.is_admin() then
      select * into c from public.characters where id = i.holder for update;   -- one bind at a time per character
      cost := greatest(0, least(10, coalesce((i.data->>'imp')::int, 1)));
      select coalesce(sum(greatest(0, least(10, coalesce((data->>'imp')::int, 1)))), 0) into used
        from public.legend_items where holder = i.holder and bound and id <> item;
      select coalesce(sum((m->>'v')::int), 0) into bonus
        from public.legend_items b, jsonb_array_elements(coalesce(public._legend_strip(b.data, b.stage, b.revealed)->'mods', '[]'::jsonb)) m
       where b.holder = i.holder and b.bound and b.id <> item and m->>'k' = 'imp' and coalesce(m->>'cond', 'always') = 'always' and (m->>'v') ~ '^-?[0-9]+$';
      lim := greatest(0, least(10, public._race_imp(c.data->>'raceId', c.data->>'formerRaceId')
        + coalesce((select round((data->>'imp')::numeric)::int from public.character_grants where character_id = i.holder and (data->>'imp') ~ '^-?[0-9]+(\.[0-9]+)?$'), 0) + bonus));
      lim := least(lim, greatest(0, least(10, coalesce(imp, 0))));
      if used + cost > lim then
        raise exception 'Not enough I.M.P.: binding this needs % and % of % is already used', cost, used, lim;
      end if;
    end if;
  elsif i.bound and coalesce((i.data->'artifact'->>'bound')::boolean, false) and not public.is_admin() then
    raise exception 'It won''t let go of you';
  end if;
  update public.legend_items set bound = on_ where id = item;
end $$;
revoke all on function public.legend_bind(uuid, boolean, int) from public, anon;
grant execute on function public.legend_bind(uuid, boolean, int) to authenticated;

-- a legendary item's rider fires (on a hit, a crit or a kill): its dice (or healing) roll into the dice log, with what it does
-- and to whom in detail.legend, so the DM's combat tracker can put its status on the target. Only riders the player can see
-- (at the item's stage, not hidden) fire, and only from a bound item they hold.
create or replace function public.legend_rider(item uuid, rid text, on_ text, target text default null) returns public.rolls
language plpgsql security definer set search_path = public as $$
declare i public.legend_items; d jsonb; s jsonb; r jsonb; camp uuid; dice text; row public.rolls; label text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into i from public.legend_items where id = item;
  if not found or i.holder is null or not i.bound then raise exception 'That item isn''t bound to you'; end if;
  if not (public.is_admin() or exists (select 1 from public.characters where id = i.holder and owner_id = auth.uid())) then raise exception 'That item isn''t yours'; end if;
  if on_ not in ('hit', 'crit', 'kill') then raise exception 'A rider fires on a hit, a crit or a kill'; end if;
  select campaign_id into camp from public.characters where id = i.holder;
  if camp is null then raise exception 'Put the character in a campaign to roll into its dice log'; end if;
  d := public._legend_strip(i.data, i.stage, i.revealed);
  select x into r from jsonb_array_elements(coalesce(d->'riders', '[]'::jsonb)) x where x->>'id' = rid limit 1;
  if r is null and i.set_id is not null then
    select public._legend_strip(data, 9, revealed) into s from public.legend_sets where id = i.set_id;
    select x into r from jsonb_array_elements(coalesce(s->'riders', '[]'::jsonb)) x where x->>'id' = rid limit 1;
  end if;
  if r is null then raise exception 'That item has no such rider'; end if;
  if coalesce(r->>'on', 'hit') <> on_ then raise exception 'That rider doesn''t fire on a %', on_; end if;
  dice := coalesce(nullif(r->>'dice', ''), nullif(r->>'heal', ''), '0');
  label := left(coalesce(nullif(d->>'name', ''), 'Legendary item') || ' (' || case on_ when 'crit' then 'a crit' when 'kill' then 'a kill' else 'a hit' end || ')'
    || case when coalesce(target, '') <> '' then ' → ' || left(target, 40) else '' end, 120);
  row := public.roll_dice(camp, i.holder, label, dice, null, 'normal', 0, 0, false, false);
  update public.rolls set detail = detail || jsonb_build_object('legend', jsonb_strip_nulls(jsonb_build_object('item', i.id, 'rider', rid, 'on', on_,
      'target', nullif(left(coalesce(target, ''), 80), ''), 'status', nullif(r->>'status', ''), 'stacks', coalesce((r->>'stacks')::int, 1),
      'heal', case when nullif(r->>'dice', '') is null and nullif(r->>'heal', '') is not null then true end,
      'type', nullif(r->>'type', ''), 'text', nullif(left(coalesce(r->>'text', ''), 200), ''))))
   where id = row.id returning * into row;
  return row;
end $$;
revoke all on function public.legend_rider(uuid, text, text, text) from public, anon;
grant execute on function public.legend_rider(uuid, text, text, text) to authenticated;

-- =====================================================================
--  A session running now: the DM starts it on their home page and ends it there, or it ends by itself after
--  12 hours. While one runs, the new layout turns everyone's home page into Tonight at the table.
--  Only the DM starts or ends it (session_start, session_end); the party reads it through session_now.
-- =====================================================================
create table if not exists public.live_session (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  started_at  timestamptz not null default now(),
  ends_at     timestamptz not null,
  started_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  check (ends_at > started_at)
);
alter table public.live_session enable row level security;
revoke all on public.live_session from anon;
revoke insert, update, delete on public.live_session from authenticated;
drop policy if exists "the party sees it" on public.live_session;
create policy "the party sees it" on public.live_session for select to authenticated using (public.is_admin() or public.is_member(campaign_id));

-- whether a session is running in campaign c, by the server's clock: { active, started_at, ends_at, now }
create or replace function public.session_now(c uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.live_session;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not (public.is_admin() or public.is_member(c)) then raise exception 'That isn''t your campaign'; end if;
  select * into s from public.live_session where campaign_id = c;
  return jsonb_build_object('active', found and s.ends_at > now(), 'started_at', case when found and s.ends_at > now() then s.started_at end,
    'ends_at', case when found and s.ends_at > now() then s.ends_at end, 'now', now());
end $$;

-- a new session gives back every "per session" use in the campaign, as each Play sheet's New session button does:
-- uses on the sheet, and legendary abilities, charged spells and pools that lose some each session
create or replace function public._num(v text) returns numeric
language sql immutable as $$ select case when v ~ '^\s*-?\d+(\.\d+)?\s*$' then v::numeric end $$;
revoke all on function public._num(text) from public, anon;

create or replace function public._legend_session(lg jsonb, k text, def jsonb) returns jsonb
language plpgsql immutable as $$
declare st jsonb := coalesce(lg->k, '{}'::jsonb); u jsonb; p jsonb; cc jsonb; x jsonb; v numeric; dec numeric; moved boolean := false;
begin
  if def is null then return lg; end if;
  if jsonb_typeof(st->'used') = 'object' then
    u := st->'used';
    for x in select * from jsonb_array_elements(case when jsonb_typeof(def->'abilities') = 'array' then def->'abilities' else '[]'::jsonb end) loop
      if x->>'per' = 'session' and u ? (x->>'id') then u := u - (x->>'id'); moved := true; end if;
    end loop;
    st := st || jsonb_build_object('used', u);
  end if;
  if jsonb_typeof(st->'ch') = 'object' then
    cc := st->'ch';
    for x in select * from jsonb_array_elements(case when jsonb_typeof(def->'spells') = 'array' then def->'spells' else '[]'::jsonb end) loop
      if x->>'kind' in ('charges', 'per') and x->>'per' = 'session' and cc ? (x->>'id') then cc := cc - (x->>'id'); moved := true; end if;
    end loop;
    st := st || jsonb_build_object('ch', cc);
  end if;
  p := case when jsonb_typeof(st->'pool') = 'object' then st->'pool' else '{}'::jsonb end;
  for x in select * from jsonb_array_elements(case when jsonb_typeof(def->'pools') = 'array' then def->'pools' else '[]'::jsonb end) loop
    dec := public._num(x->>'decay');
    if dec > 0 and x->>'decayPer' = 'session' then
      v := coalesce(public._num(p->>(x->>'id')), public._num(x->>'start'), 0);
      if v > 0 then p := p || jsonb_build_object(x->>'id', greatest(0, v - dec)); moved := true; end if;
    end if;
  end loop;
  if not moved then return lg; end if;
  return lg || jsonb_build_object(k, st || jsonb_build_object('pool', p));
end $$;
revoke all on function public._legend_session(jsonb, text, jsonb) from public, anon;

create or replace function public._session_reset(c uuid) returns int
language plpgsql security definer set search_path = public as $$
declare ch record; it record; d jsonb; lg jsonb; seen uuid[]; n int := 0;
begin
  for ch in select id from public.characters where campaign_id = c loop
    select data into d from public.character_play where character_id = ch.id for update;
    if not found then continue; end if;
    if jsonb_typeof(d->'trackers') = 'array' then
      d := jsonb_set(d, '{trackers}', (select coalesce(jsonb_agg(case when jsonb_typeof(t) = 'object' and t->>'per' = 'session' then t || '{"used":0}'::jsonb else t end order by o), '[]'::jsonb)
        from jsonb_array_elements(d->'trackers') with ordinality as x(t, o)));
    end if;
    lg := case when jsonb_typeof(d->'legend') = 'object' then d->'legend' else '{}'::jsonb end;
    seen := '{}';
    for it in select i.id, i.data, i.set_id, s.data as sdata from public.legend_items i left join public.legend_sets s on s.id = i.set_id where i.holder = ch.id loop
      lg := public._legend_session(lg, it.id::text, it.data);
      if it.set_id is not null and not it.set_id = any(seen) then seen := seen || it.set_id; lg := public._legend_session(lg, 'set:' || it.set_id, it.sdata); end if;
    end loop;
    if lg <> '{}'::jsonb then d := d || jsonb_build_object('legend', lg); end if;
    update public.character_play set data = d, updated_by = auth.uid(), updated_at = now() where character_id = ch.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._session_reset(uuid) from public, anon, authenticated;

create or replace function public.session_start(c uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the DM starts a session'; end if;
  if not exists (select 1 from public.campaigns where id = c) then raise exception 'No such campaign'; end if;
  -- a new session (not one already running) gives back the party's per-session uses
  if not exists (select 1 from public.live_session where campaign_id = c and ends_at > now()) then perform public._session_reset(c); end if;
  insert into public.live_session (campaign_id, started_at, ends_at, started_by) values (c, now(), now() + interval '12 hours', auth.uid())
  on conflict (campaign_id) do update set started_at = case when public.live_session.ends_at > now() then public.live_session.started_at else now() end,
    ends_at = case when public.live_session.ends_at > now() then public.live_session.ends_at else now() + interval '12 hours' end,
    started_by = case when public.live_session.ends_at > now() then public.live_session.started_by else auth.uid() end;
  return public.session_now(c);
end $$;

create or replace function public.session_end(c uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the DM ends a session'; end if;
  delete from public.live_session where campaign_id = c;
  return public.session_now(c);
end $$;
revoke all on function public.session_now(uuid), public.session_start(uuid), public.session_end(uuid) from public, anon;
grant execute on function public.session_now(uuid), public.session_start(uuid), public.session_end(uuid) to authenticated;

-- =====================================================================
--  Markets (from the Market Price Ledger).
--  Towns (DM only): a settlement size, market sliders, events that fade as the calendar moves, a trade profile and a
--  reputation; the DM's market page prices the item list for the town and generates shops. A generated shop kept in a
--  town is a normal shop (shops.town_id, shops.gen) whose generated stock lines (shop_stock.gen) restock and reprice
--  every Cemesday from the campaign calendar (shops.stocked = the calendar week last stocked).
--  Haggling: once a week per shop, a character rolls CHA (shop_haggle); the result changes what shop_buy charges them.
-- =====================================================================
create table if not exists public.market_towns (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name        text not null check (length(name) between 1 and 80),
  data        jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and length(data::text) <= 20000),
  day         int check (day is null or day between 0 and 100000000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists market_towns_camp_idx on public.market_towns(campaign_id, name);
alter table public.market_towns enable row level security;
revoke all on public.market_towns from anon;
drop policy if exists "towns: DM only" on public.market_towns;
create policy "towns: DM only" on public.market_towns for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop trigger if exists market_towns_touch on public.market_towns;
create trigger market_towns_touch before update on public.market_towns for each row execute function public.touch_updated_at();

alter table public.shops add column if not exists town_id uuid references public.market_towns(id) on delete set null;
alter table public.shops add column if not exists gen jsonb check (gen is null or (jsonb_typeof(gen) = 'object' and length(gen::text) <= 20000));
alter table public.shops add column if not exists stocked int;
alter table public.shop_stock add column if not exists gen boolean not null default false;

create table if not exists public.shop_haggle (
  shop_id      uuid not null references public.shops(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  week         int not null,
  pct          int not null check (pct between -50 and 50),
  roll_id      bigint,
  created_at   timestamptz not null default now(),
  primary key (shop_id, character_id, week)
);
alter table public.shop_haggle enable row level security;
revoke all on public.shop_haggle from anon;
revoke insert, update, delete on public.shop_haggle from authenticated;
drop policy if exists "haggle: own or DM" on public.shop_haggle;
create policy "haggle: own or DM" on public.shop_haggle for select to authenticated
  using (public.is_admin() or exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid()));
drop policy if exists "haggle: DM clears" on public.shop_haggle;
create policy "haggle: DM clears" on public.shop_haggle for delete to authenticated using (public.is_admin());
grant delete on public.shop_haggle to authenticated;

-- the week a shop's campaign is in (calendar day / 7; week 0 before the calendar is set)
create or replace function public._shop_week(c uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select day from public.campaign_calendar where campaign_id = c), 0) / 7
$$;
-- what haggling this week did to a character's prices at a shop: +10 = 10% cheaper
create or replace function public._shop_haggled(sh uuid, ch uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select h.pct from public.shop_haggle h join public.shops s on s.id = h.shop_id
    where h.shop_id = sh and h.character_id = ch and h.week = public._shop_week(s.campaign_id)), 0)
$$;
revoke all on function public._shop_week(uuid), public._shop_haggled(uuid, uuid) from public, anon, authenticated;

-- haggle: a CHA check (d20 + bonus + the merchant's toughness, at least CHA passes; 20 always passes, 1 always fails),
-- rolled into the dice log. Pass by 10+ = 15% off, 5+ = 10%, 0+ = 5%; fail by up to 5 = no change, more = 10% dearer;
-- natural 20 = 20% off, natural 1 = 20% dearer. One try per shop per character per in-world week.
create or replace function public.shop_haggle(sh uuid, ch uuid, cha int, bonus int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.shops; wk int; tough int; r public.rolls; nat int; margin int; p int;
begin
  select * into s from public.shops where id = sh;
  if not found then raise exception 'That shop isn''t there any more'; end if;
  perform public._money_member(s.campaign_id); perform public._money_own(s.campaign_id, ch);
  if not s.open and not public.is_admin() then raise exception 'This shop is closed'; end if;
  if cha is null or cha < 1 or cha > 40 then raise exception 'Your CHA isn''t set on your sheet'; end if;
  wk := public._shop_week(s.campaign_id);
  if exists (select 1 from public.shop_haggle where shop_id = sh and character_id = ch and week = wk) then
    raise exception 'You''ve already haggled here this week';
  end if;
  tough := greatest(-6, least(4, coalesce((s.gen->>'tough')::int, 0)));
  r := public.roll_dice(s.campaign_id, ch, left('Haggle at ' || s.name, 120), 'd20', cha, 'normal', greatest(-20, least(20, coalesce(bonus, 0))) + tough);
  nat := (r.detail->>'nat')::int; margin := r.total - cha;
  p := case when nat = 20 then 20 when nat = 1 then -20 when margin >= 10 then 15 when margin >= 5 then 10 when margin >= 0 then 5 when margin >= -5 then 0 else -10 end;
  insert into public.shop_haggle (shop_id, character_id, week, pct, roll_id) values (sh, ch, wk, p, r.id);
  return jsonb_build_object('pct', p, 'nat', nat, 'total', r.total, 'need', cha, 'tough', tough);
end $$;
revoke all on function public.shop_haggle(uuid, uuid, int, int) from public, anon;
grant execute on function public.shop_haggle(uuid, uuid, int, int) to authenticated;

-- shop_terms also says what haggling this week did (pct already includes it)
create or replace function public.shop_terms(sh uuid, ch uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.shops; sd int := 0; hg int;
begin
  select * into s from public.shops where id = sh;
  if not found then raise exception 'That shop isn''t there any more'; end if;
  if not (public.is_admin() or (s.open and public.is_member(s.campaign_id) and exists (select 1 from public.characters where id = ch and owner_id = auth.uid()))) then
    raise exception 'That shop isn''t open to you';
  end if;
  if s.faction_id is not null then sd := public._standing(s.campaign_id, s.faction_id, ch); end if;
  hg := public._shop_haggled(sh, ch);
  return jsonb_build_object('pct', greatest(1, 100 - 5 * sd - hg), 'refuse', sd <= -4, 'haggle', hg,
    'haggled', exists (select 1 from public.shop_haggle where shop_id = sh and character_id = ch and week = public._shop_week(s.campaign_id)));
end $$;
revoke all on function public.shop_terms(uuid, uuid) from public, anon;
grant execute on function public.shop_terms(uuid, uuid) to authenticated;

-- ============================================================================
--  Enchanting (Crafting → Enchanting table). The runes game: the server draws the runes and
--  spins the Wheel, so nobody can redraw or respin from the browser. Safe to run again.
--  Runes drawn: 12 + 6 a tier (18 at tier 1, 48 at tier 6); the player chooses how many are vowels.
--  The chance the enchantment binds is the runes used in the inscription against the tier's mark (8 + 4 a tier,
--  12 at tier 1, 32 at tier 6), at most 95%, so the Wheel always has a say.
--  Enchanting rank (the soft skill, the character's own ranks plus the DM's) adds perks on the table:
--  Trained redraws 1 rune, Expert up to 3, Master also gets a blank rune (any letter), Grandmaster picks 1 rune, Legendary 2.
--  A binding waits for the DM (pending); a fading spends the reagent.
-- ============================================================================
create table if not exists public.item_enchants (
  id           uuid primary key default gen_random_uuid(),
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  item_id      text not null check (length(item_id) between 1 and 40),
  item_name    text not null check (length(item_name) between 1 and 120),
  name         text not null check (length(name) between 1 and 80),
  effect       text check (effect is null or length(effect) <= 600),
  kind         text not null default 'perm' check (kind in ('perm', 'recharge', 'charges', 'single')),
  tier         int not null check (tier between 1 and 9),
  game         text not null default 'runes' check (length(game) <= 20),
  letters      text check (letters is null or length(letters) <= 60),
  inscription  text check (inscription is null or length(inscription) <= 300),
  used         int,
  chance       numeric,
  roll         numeric,
  reagent_cp   bigint not null default 0 check (reagent_cp >= 0),
  from_pack    boolean not null default false,
  status       text not null default 'drawn' check (status in ('drawn', 'pending', 'approved', 'declined', 'failed', 'removed', 'cancelled')),
  dm_note      text check (dm_note is null or length(dm_note) <= 600),
  created_at   timestamptz not null default now(),
  answered_at  timestamptz
);
-- since v71: more runes (up to 49) and the Enchanting rank's perks
alter table public.item_enchants add column if not exists perks jsonb not null default '{}'::jsonb;
alter table public.item_enchants drop constraint if exists item_enchants_letters_check;
alter table public.item_enchants add constraint item_enchants_letters_check check (letters is null or length(letters) <= 60);
create index if not exists item_enchants_char_idx on public.item_enchants(character_id, status);
create index if not exists item_enchants_camp_idx on public.item_enchants(campaign_id, status);
alter table public.item_enchants enable row level security;
revoke all on public.item_enchants from anon;
revoke insert, update, delete on public.item_enchants from authenticated;
drop policy if exists "enchants: own or DM" on public.item_enchants;
create policy "enchants: own or DM" on public.item_enchants for select to authenticated
  using (public.is_admin() or exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid()));

-- a reagent of each tier at its ordinary market price (the item list's Basic to Divine enchanting reagent)
create or replace function public._reagent_cp(t int) returns bigint
language sql immutable as $$
  select (array[15000, 45000, 150000, 600000, 3000000, 15000000, 60000000, 300000000, 1500000000]::bigint[])[greatest(1, least(9, t))]
$$;
revoke all on function public._reagent_cp(int) from public, anon, authenticated;

-- n runes from a satchel, the way the workshop game draws them (each letter as often as its weight; the satchel refills when empty)
create or replace function public._rune_draw(satchel text, n int) returns text
language plpgsql volatile as $$
declare deck text := ''; res text := ''; i int; p int;
begin
  for i in 1..greatest(0, n) loop
    if deck = '' then deck := satchel; end if;
    p := 1 + floor(random() * length(deck))::int;
    res := res || substr(deck, p, 1);
    deck := overlay(deck placing '' from p for 1);
  end loop;
  return res;
end $$;
revoke all on function public._rune_draw(text, int) from public, anon, authenticated;

-- the two satchels the runes come from (each letter as often as its weight)
create or replace function public._rune_vowels() returns text language sql immutable as $$
  select repeat('A', 15) || repeat('E', 21) || repeat('I', 13) || repeat('O', 13) || repeat('U', 5)
$$;
create or replace function public._rune_cons() returns text language sql immutable as $$
  select repeat('B', 2) || repeat('C', 3) || repeat('D', 6) || repeat('F', 2) || repeat('G', 3) || repeat('H', 2) || 'JK' || repeat('L', 5) || repeat('M', 4)
     || repeat('N', 8) || repeat('P', 4) || 'Q' || repeat('R', 9) || repeat('S', 9) || repeat('T', 9) || 'VWXYZ'
$$;
-- a character's Enchanting rank: their own ranks (data.lv.skills) plus the DM's (character_grants.data.skills), 0 to 5
create or replace function public._enchant_rank(ch uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare own int := 0; dm int := 0;
begin
  select coalesce(sum(case when v ~ '^[0-9]+$' then v::int else 0 end), 0) into own
    from public.characters c, jsonb_each_text(case when jsonb_typeof(c.data->'lv'->'skills') = 'object' then c.data->'lv'->'skills' else '{}'::jsonb end) as e(k, v)
   where c.id = ch and lower(e.k) = 'enchanting';
  select coalesce(sum(case when (x->>'ranks') ~ '^[0-9]+$' then (x->>'ranks')::int else 0 end), 0) into dm
    from public.character_grants g, jsonb_array_elements(case when jsonb_typeof(g.data->'skills') = 'array' then g.data->'skills' else '[]'::jsonb end) as x
   where g.character_id = ch and lower(x->>'name') = 'enchanting';
  return greatest(0, least(5, own + dm));
end $$;
revoke all on function public._rune_vowels(), public._rune_cons(), public._enchant_rank(uuid) from public, anon, authenticated;

-- 1. choose the item and the enchantment, pay the reagent (or say it's in the pack), and cast the runes
create or replace function public.enchant_draw(ch uuid, item text, item_label text, ench jsonb, tier_n int, vowels int, pack boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare c uuid; cost bigint; n int; v int; k text; rid uuid; runes text; vs text; cs text; i int; j int; t text; rk int; pk jsonb;
begin
  select campaign_id into c from public.characters where id = ch;
  if c is null then raise exception 'Put the character in a campaign first'; end if;
  perform public._money_member(c); perform public._money_own(c, ch);
  if coalesce(tier_n, 0) < 1 or tier_n > 6 then raise exception 'Choose a tier from 1 to 6'; end if;
  if coalesce(trim(item), '') = '' or coalesce(trim(item_label), '') = '' then raise exception 'Choose the item to enchant'; end if;
  if ench is null or coalesce(trim(ench->>'name'), '') = '' then raise exception 'Name the enchantment'; end if;
  if exists (select 1 from public.item_enchants e where e.character_id = ch and e.status = 'drawn') then
    raise exception 'Finish the runes already on the table first';
  end if;
  k := coalesce(ench->>'kind', 'perm'); if k not in ('perm', 'recharge', 'charges', 'single') then k := 'perm'; end if;
  n := 12 + 6 * tier_n;
  v := greatest(0, least(n, coalesce(vowels, n * 2 / 5)));
  vs := public._rune_vowels(); cs := public._rune_cons();
  runes := public._rune_draw(vs, v) || public._rune_draw(cs, n - v);
  rk := public._enchant_rank(ch);
  if rk >= 3 then runes := runes || '?'; end if;   -- Master: a blank rune that stands for any letter
  pk := jsonb_build_object('rank', rk, 'redraws', case when rk >= 2 then 3 when rk = 1 then 1 else 0 end,
    'picks', case when rk >= 5 then 2 when rk = 4 then 1 else 0 end);
  for i in reverse length(runes)..2 loop   -- shuffle, so the vowels aren't all first
    j := 1 + floor(random() * i)::int;
    t := substr(runes, i, 1);
    runes := overlay(overlay(runes placing substr(runes, j, 1) from i for 1) placing t from j for 1);
  end loop;
  cost := case when coalesce(pack, false) then 0 else public._reagent_cp(tier_n) end;
  if cost > 0 then
    perform public._money_lock(c);
    if public._money_balance(c, ch) < cost then
      raise exception 'Not enough in this purse for the reagent (it has %)', public._money_fmt(public._money_balance(c, ch));
    end if;
    insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason)
    values (c, ch, -cost, 'spend', left(format('Enchanting reagent (tier %s) for %s', tier_n, item_label), 200));
  end if;
  insert into public.item_enchants (campaign_id, character_id, item_id, item_name, name, effect, kind, tier, letters, reagent_cp, from_pack, status, perks)
  values (c, ch, left(item, 40), left(item_label, 120), left(trim(ench->>'name'), 80), left(nullif(trim(ench->>'effect'), ''), 600), k, tier_n,
    runes, cost, coalesce(pack, false), 'drawn', pk)
  returning id into rid;
  return jsonb_build_object('id', rid, 'letters', runes, 'cost', cost, 'perks', pk);
end $$;

-- 1b. the Enchanting rank's perks, before sealing: redraw the rune at pos (1-based) from its own satchel,
--     or (with a letter) pick what it becomes. Each use is counted down in perks.
create or replace function public.enchant_tweak(eid uuid, pos int, letter text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.item_enchants; pk jsonb; old text; nw text; lt text;
begin
  select * into e from public.item_enchants where id = eid for update;
  if not found then raise exception 'Those runes aren''t on the table'; end if;
  perform public._money_own(e.campaign_id, e.character_id);
  if e.status <> 'drawn' then raise exception 'The Wheel has already turned for this one'; end if;
  if pos is null or pos < 1 or pos > length(e.letters) then raise exception 'Choose one of your runes'; end if;
  old := substr(e.letters, pos, 1);
  if old = '?' then raise exception 'The blank rune can already be any letter'; end if;
  pk := coalesce(e.perks, '{}'::jsonb);
  lt := upper(trim(coalesce(letter, '')));
  if lt = '' then
    if coalesce((pk->>'redraws')::int, 0) < 1 then raise exception 'No redraws left'; end if;
    nw := public._rune_draw(case when old in ('A', 'E', 'I', 'O', 'U') then public._rune_vowels() else public._rune_cons() end, 1);
    pk := jsonb_set(pk, '{redraws}', to_jsonb((pk->>'redraws')::int - 1));
  else
    if lt !~ '^[A-Z]$' then raise exception 'Pick a letter from A to Z'; end if;
    if coalesce((pk->>'picks')::int, 0) < 1 then raise exception 'No picks left'; end if;
    nw := lt;
    pk := jsonb_set(pk, '{picks}', to_jsonb((pk->>'picks')::int - 1));
  end if;
  update public.item_enchants set letters = overlay(letters placing nw from pos for 1), perks = pk where id = eid;
  return jsonb_build_object('letters', overlay(e.letters placing nw from pos for 1), 'perks', pk, 'was', old, 'now', nw);
end $$;

-- 2. seal the inscription and spin the Wheel of Fate (once)
create or replace function public.enchant_seal(eid uuid, txt text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.item_enchants; w text; pool text; i int; pos int; nused int; p numeric; r numeric; st text;
begin
  select * into e from public.item_enchants where id = eid for update;
  if not found then raise exception 'Those runes aren''t on the table'; end if;
  perform public._money_own(e.campaign_id, e.character_id);
  if e.status <> 'drawn' then raise exception 'The Wheel has already turned for this one'; end if;
  w := upper(regexp_replace(coalesce(txt, ''), '[^A-Za-z]', '', 'g'));
  if w = '' then raise exception 'Write the inscription first'; end if;
  if length(trim(txt)) > 300 then raise exception 'Keep the inscription under 300 characters'; end if;
  pool := upper(coalesce(e.letters, ''));
  for i in 1..length(w) loop
    pos := strpos(pool, substr(w, i, 1));
    if pos = 0 then pos := strpos(pool, '?'); end if;   -- the blank rune stands in
    if pos = 0 then raise exception 'You call on a rune you don''t hold: %', substr(w, i, 1); end if;
    pool := overlay(pool placing '' from pos for 1);
  end loop;
  nused := length(w);
  p := least(0.95, round(nused::numeric / (8 + 4 * e.tier), 4));   -- against the tier's mark, at most 95%
  r := round(random()::numeric, 4);
  st := case when r < p then 'pending' else 'failed' end;
  update public.item_enchants set inscription = left(trim(txt), 300), used = nused, chance = p, roll = r, status = st,
    answered_at = case when st = 'failed' then now() end
  where id = eid;
  return jsonb_build_object('status', st, 'chance', p, 'roll', r, 'used', nused, 'of', length(e.letters), 'mark', 8 + 4 * e.tier);
end $$;

-- the DM approves (optionally at another tier, with a note) or turns it down (the reagent goes back to the purse)
create or replace function public.enchant_answer(eid uuid, accept boolean, new_tier int default null, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare e public.item_enchants;
begin
  if not public.is_admin() then raise exception 'Only the DM answers enchantments'; end if;
  select * into e from public.item_enchants where id = eid for update;
  if not found or e.status <> 'pending' then raise exception 'That enchantment isn''t waiting any more'; end if;
  if accept then
    update public.item_enchants set status = 'approved', tier = coalesce(greatest(1, least(9, new_tier)), tier), dm_note = left(nullif(trim(note), ''), 600), answered_at = now() where id = eid;
  else
    update public.item_enchants set status = 'declined', dm_note = left(nullif(trim(note), ''), 600), answered_at = now() where id = eid;
    if e.reagent_cp > 0 then
      insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason)
      values (e.campaign_id, e.character_id, e.reagent_cp, 'adjust', left(format('Reagent back: %s on %s was turned down', e.name, e.item_name), 200));
    end if;
  end if;
end $$;

-- the player walks away from runes on the table (the reagent is spent), withdraws one still waiting (reagent back),
-- or strips one from the item (nothing back)
create or replace function public.enchant_withdraw(eid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e public.item_enchants;
begin
  select * into e from public.item_enchants where id = eid for update;
  if not found then raise exception 'That enchantment isn''t there'; end if;
  perform public._money_own(e.campaign_id, e.character_id);
  if e.status = 'drawn' then
    update public.item_enchants set status = 'failed', answered_at = now() where id = eid;
  elsif e.status = 'pending' then
    update public.item_enchants set status = 'cancelled', answered_at = now() where id = eid;
    if e.reagent_cp > 0 then
      insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason)
      values (e.campaign_id, e.character_id, e.reagent_cp, 'adjust', left(format('Reagent back: %s on %s withdrawn', e.name, e.item_name), 200));
    end if;
  elsif e.status = 'approved' then
    update public.item_enchants set status = 'removed', answered_at = now() where id = eid;
  else raise exception 'That enchantment is already settled';
  end if;
end $$;
revoke all on function public.enchant_draw(uuid, text, text, jsonb, int, int, boolean), public.enchant_seal(uuid, text), public.enchant_tweak(uuid, int, text),
  public.enchant_answer(uuid, boolean, int, text), public.enchant_withdraw(uuid) from public, anon;
grant execute on function public.enchant_draw(uuid, text, text, jsonb, int, int, boolean), public.enchant_seal(uuid, text), public.enchant_tweak(uuid, int, text),
  public.enchant_answer(uuid, boolean, int, text), public.enchant_withdraw(uuid) to authenticated;

-- ============================================================================
--  Holdings (Party → Holdings, B16): a keep, ship, shop, temple or guildhall the party owns. Safe to run again.
--  The catalogue (kinds, upgrades, staff wages, the event table) is content/holdings.json, marked Draft until Josh
--  signs it off; the DM's browser reads it and sends the numbers, so only the DM can spend or settle.
--  Money moves in and out of the party purse (money_tx with no character): buying, upgrades, the weekly income less
--  wages every Cemesday (settled from the DM's browser as the calendar moves), and events.
--  Players see their campaign's holdings the DM hasn't hidden, with the log, and can ask for an upgrade.
-- ============================================================================
create table if not exists public.holdings (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  kind        text not null check (kind ~ '^[a-z][a-z0-9_-]{0,29}$'),
  name        text not null check (length(trim(name)) between 1 and 80),
  notes       text check (notes is null or length(notes) <= 2000),
  upgrades    jsonb not null default '[]'::jsonb check (jsonb_typeof(upgrades) = 'array' and length(upgrades::text) <= 4000),
  staff       jsonb not null default '{}'::jsonb check (jsonb_typeof(staff) = 'object' and length(staff::text) <= 2000),
  paid_day    int,
  hidden      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists holdings_campaign_idx on public.holdings(campaign_id);
-- what some kinds keep besides staff and upgrades: a company's quality and morale, a title's rank and liege, a sanctum's key
alter table public.holdings add column if not exists extra jsonb not null default '{}'::jsonb;
alter table public.holdings drop constraint if exists holdings_extra_check;
alter table public.holdings add constraint holdings_extra_check check (jsonb_typeof(extra) = 'object' and length(extra::text) <= 2000);
create table if not exists public.holding_log (
  id          bigint generated always as identity primary key,
  holding_id  uuid not null references public.holdings(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  kind        text not null check (kind in ('bought', 'granted', 'upgrade', 'income', 'short', 'event', 'asked', 'declined')),
  text        text not null check (length(text) between 1 and 400),
  amount_cp   bigint not null default 0,
  game_day    int,
  by_user     uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists holding_log_idx on public.holding_log(holding_id, id desc);
create table if not exists public.holding_asks (
  id          uuid primary key default gen_random_uuid(),
  holding_id  uuid not null references public.holdings(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  upgrade     text not null check (upgrade ~ '^[a-z][a-z0-9_-]{0,39}$'),
  note        text check (note is null or length(note) <= 400),
  status      text not null default 'asked' check (status in ('asked', 'approved', 'declined', 'withdrawn')),
  dm_note     text check (dm_note is null or length(dm_note) <= 400),
  asked_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  answered_at timestamptz
);
create index if not exists holding_asks_idx on public.holding_asks(campaign_id, status);
alter table public.holdings enable row level security;
alter table public.holding_log enable row level security;
alter table public.holding_asks enable row level security;
revoke all on public.holdings, public.holding_log, public.holding_asks from anon;
revoke insert, update, delete on public.holding_log, public.holding_asks from authenticated;
drop policy if exists "holdings: the party reads" on public.holdings;
drop policy if exists "holdings: DM keeps them" on public.holdings;
drop policy if exists "holding log: the party reads" on public.holding_log;
drop policy if exists "holding asks: the party reads" on public.holding_asks;
create policy "holdings: the party reads" on public.holdings for select to authenticated using (public.is_admin() or (not hidden and public.is_member(campaign_id)));
create policy "holdings: DM keeps them" on public.holdings for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "holding log: the party reads" on public.holding_log for select to authenticated
  using (public.is_admin() or exists (select 1 from public.holdings h where h.id = holding_id and not h.hidden and public.is_member(h.campaign_id)));
create policy "holding asks: the party reads" on public.holding_asks for select to authenticated
  using (public.is_admin() or exists (select 1 from public.holdings h where h.id = holding_id and not h.hidden and public.is_member(h.campaign_id)));

create or replace function public._holding_dm() returns void language plpgsql stable security definer set search_path = public as $$
begin if not public.is_admin() then raise exception 'Only the DM runs holdings'; end if; end $$;
-- take cp from the party purse (raises if it can't pay)
create or replace function public._holding_spend(c uuid, cp bigint, why text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(cp, 0) <= 0 then return; end if;
  perform public._money_lock(c);
  if public._money_balance(c, null) < cp then
    raise exception 'The party purse is short: it has %, and this needs %', public._money_fmt(public._money_balance(c, null)), public._money_fmt(cp);
  end if;
  insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason) values (c, null, -cp, 'spend', left(why, 200));
end $$;
revoke all on function public._holding_dm(), public._holding_spend(uuid, bigint, text) from public, anon, authenticated;

-- the DM grants a holding (price 0) or sells it to the party (the price comes out of the party purse)
create or replace function public.holding_make(c uuid, kind_k text, nm text, price_cp bigint, gday int default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  perform public._holding_dm();
  if not exists (select 1 from public.campaigns where id = c) then raise exception 'No such campaign'; end if;
  if coalesce(trim(nm), '') = '' then raise exception 'Name the holding'; end if;
  if coalesce(price_cp, 0) < 0 then raise exception 'The price can''t be below 0'; end if;
  insert into public.holdings (campaign_id, kind, name, paid_day) values (c, kind_k, left(trim(nm), 80), gday) returning id into hid;
  perform public._holding_spend(c, price_cp, format('Bought %s', left(trim(nm), 80)));
  insert into public.holding_log (holding_id, campaign_id, kind, text, amount_cp, game_day)
  values (hid, c, case when coalesce(price_cp, 0) > 0 then 'bought' else 'granted' end,
    case when coalesce(price_cp, 0) > 0 then format('Bought for %s', public._money_fmt(price_cp)) else 'Granted by the DM' end, -coalesce(price_cp, 0), gday);
  return hid;
end $$;

-- a player asks for an upgrade (one open ask per upgrade and holding)
create or replace function public.holding_ask(hid uuid, up text, note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare h public.holdings; aid uuid;
begin
  select * into h from public.holdings where id = hid;
  if not found or (h.hidden and not public.is_admin()) then raise exception 'That holding isn''t there'; end if;
  perform public._money_member(h.campaign_id);
  if h.upgrades ? up then raise exception 'That''s already built'; end if;
  if exists (select 1 from public.holding_asks where holding_id = hid and upgrade = up and status = 'asked') then raise exception 'Someone has already asked for that'; end if;
  insert into public.holding_asks (holding_id, campaign_id, upgrade, note) values (hid, h.campaign_id, up, left(nullif(trim(note), ''), 400)) returning id into aid;
  return aid;
end $$;
create or replace function public.holding_withdraw(aid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.holding_asks set status = 'withdrawn', answered_at = now() where id = aid and status = 'asked' and (asked_by = auth.uid() or public.is_admin());
  if not found then raise exception 'That ask isn''t open'; end if;
end $$;

-- the DM builds an upgrade (paying its cost from the party purse), answering an ask if there is one
create or replace function public.holding_build(hid uuid, up text, nm text, cost_cp bigint, aid uuid default null, gday int default null) returns void
language plpgsql security definer set search_path = public as $$
declare h public.holdings;
begin
  perform public._holding_dm();
  select * into h from public.holdings where id = hid for update;
  if not found then raise exception 'That holding isn''t there'; end if;
  if up !~ '^[a-z][a-z0-9_-]{0,39}$' then raise exception 'Not an upgrade'; end if;
  if h.upgrades ? up then raise exception 'That''s already built'; end if;
  if coalesce(cost_cp, 0) < 0 then raise exception 'The cost can''t be below 0'; end if;
  perform public._holding_spend(h.campaign_id, cost_cp, format('%s for %s', left(coalesce(nm, up), 80), h.name));
  update public.holdings set upgrades = upgrades || to_jsonb(up), updated_at = now() where id = hid;
  update public.holding_asks set status = 'approved', answered_at = now() where holding_id = hid and upgrade = up and status = 'asked';
  insert into public.holding_log (holding_id, campaign_id, kind, text, amount_cp, game_day)
  values (hid, h.campaign_id, 'upgrade', left(format('Built: %s%s', coalesce(nm, up), case when coalesce(cost_cp, 0) > 0 then ' (' || public._money_fmt(cost_cp) || ')' else '' end), 400), -coalesce(cost_cp, 0), gday);
end $$;
create or replace function public.holding_decline(aid uuid, note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._holding_dm();
  update public.holding_asks set status = 'declined', dm_note = left(nullif(trim(note), ''), 400), answered_at = now() where id = aid and status = 'asked';
  if not found then raise exception 'That ask isn''t open'; end if;
end $$;
-- the DM takes an upgrade off (nothing comes back)
create or replace function public.holding_unbuild(hid uuid, up text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._holding_dm();
  update public.holdings set upgrades = coalesce((select jsonb_agg(x) from jsonb_array_elements(upgrades) x where x <> to_jsonb(up)), '[]'::jsonb), updated_at = now() where id = hid;
end $$;

-- money for the holding: the weekly settling (income less wages, worked out by the DM's browser for the Cemesdays
-- passed, up to to_day) or an event. Money in goes to the party purse; money out comes from it, and if the purse
-- can't cover it nothing is taken and the log says so.
create or replace function public.holding_money(hid uuid, amount bigint, what text, kind_k text, gday int default null, to_day int default null) returns text
language plpgsql security definer set search_path = public as $$
declare h public.holdings; res text := 'paid';
begin
  perform public._holding_dm();
  select * into h from public.holdings where id = hid for update;
  if not found then raise exception 'That holding isn''t there'; end if;
  if kind_k not in ('income', 'event') then raise exception 'Not a kind of holding money'; end if;
  if coalesce(trim(what), '') = '' then raise exception 'Say what it''s for'; end if;
  if kind_k = 'income' and to_day is not null and h.paid_day is not null and to_day <= h.paid_day then return 'already'; end if;
  if coalesce(amount, 0) > 0 then
    insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason) values (h.campaign_id, null, amount, 'deposit', left(format('%s: %s', h.name, what), 200));
  elsif coalesce(amount, 0) < 0 then
    perform public._money_lock(h.campaign_id);
    if public._money_balance(h.campaign_id, null) < -amount then res := 'short';
    else insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason) values (h.campaign_id, null, amount, 'spend', left(format('%s: %s', h.name, what), 200));
    end if;
  end if;
  insert into public.holding_log (holding_id, campaign_id, kind, text, amount_cp, game_day)
  values (hid, h.campaign_id, case when res = 'short' then 'short' else kind_k end,
    left(case when res = 'short' then format('%s (the party purse couldn''t cover %s)', what, public._money_fmt(-amount)) else what end, 400),
    case when res = 'short' then 0 else coalesce(amount, 0) end, coalesce(gday, to_day));
  if kind_k = 'income' and to_day is not null then update public.holdings set paid_day = to_day where id = hid; end if;
  return res;
end $$;
revoke all on function public.holding_make(uuid, text, text, bigint, int), public.holding_ask(uuid, text, text), public.holding_withdraw(uuid),
  public.holding_build(uuid, text, text, bigint, uuid, int), public.holding_decline(uuid, text), public.holding_unbuild(uuid, text),
  public.holding_money(uuid, bigint, text, text, int, int) from public, anon;
grant execute on function public.holding_make(uuid, text, text, bigint, int), public.holding_ask(uuid, text, text), public.holding_withdraw(uuid),
  public.holding_build(uuid, text, text, bigint, uuid, int), public.holding_decline(uuid, text), public.holding_unbuild(uuid, text),
  public.holding_money(uuid, bigint, text, text, int, int) to authenticated;

-- ============================================================================================================
-- Recipes that must be found (Crafting): which characters know a hidden recipe, and how they learned it.
-- Which recipes are hidden is in content/items.json (hiddenRecipes). The DM teaches one; a player learns one from a
-- recipe book or scroll in the pack, or by taking an item apart (both use the item up).
-- ============================================================================================================
create table if not exists public.character_recipes (
  character_id uuid not null references public.characters(id) on delete cascade,
  item_id      text not null check (length(item_id) between 1 and 80),
  how          text not null default 'taught' check (how in ('taught', 'teacher', 'book', 'scroll', 'apart', 'other')),
  learned_at   timestamptz not null default now(),
  primary key (character_id, item_id)
);
alter table public.character_recipes enable row level security;
revoke all on public.character_recipes from anon;
revoke insert, update, delete on public.character_recipes from authenticated;
grant select on public.character_recipes to authenticated;
-- a character this person owns, or one in a campaign they play in (read past the characters table's own rules)
create or replace function public._char_party(ch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.characters c where c.id = ch and (c.owner_id = auth.uid() or (c.campaign_id is not null and public.is_member(c.campaign_id))))
$$;
revoke all on function public._char_party(uuid) from public, anon;
grant execute on function public._char_party(uuid) to authenticated;
drop policy if exists "recipes: own, party or DM" on public.character_recipes;
create policy "recipes: own, party or DM" on public.character_recipes for select to authenticated using (public._char_party(character_id));

-- the DM teaches (or takes away) a recipe
create or replace function public.recipe_teach(ch uuid, item text, how_k text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the DM can teach a recipe this way'; end if;
  if not exists (select 1 from public.characters where id = ch) then raise exception 'That character isn''t there'; end if;
  if coalesce(trim(item), '') = '' or length(item) > 80 then raise exception 'Choose the recipe'; end if;
  insert into public.character_recipes (character_id, item_id, how) values (ch, item, coalesce(how_k, 'taught'))
  on conflict (character_id, item_id) do update set how = excluded.how;
end $$;
create or replace function public.recipe_forget(ch uuid, item text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the DM can take a recipe away'; end if;
  delete from public.character_recipes where character_id = ch and item_id = item;
end $$;
-- a player learns from something in the pack: a recipe book or scroll (how_k 'book' / 'scroll'), or by taking the item
-- apart ('apart'); one of that pack entry is used up either way
create or replace function public.recipe_learn(ch uuid, entry text, item text, how_k text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.characters; items jsonb; i int; hit boolean := false; q int;
begin
  select * into c from public.characters where id = ch for update;
  if not found or not (c.owner_id = auth.uid() or public.is_admin()) then raise exception 'That character isn''t yours'; end if;
  if how_k not in ('book', 'scroll', 'apart') then raise exception 'Learn it from a book, a scroll or by taking one apart'; end if;
  if coalesce(trim(item), '') = '' or length(item) > 80 then raise exception 'Choose the recipe'; end if;
  if exists (select 1 from public.character_recipes where character_id = ch and item_id = item) then raise exception 'They already know that recipe'; end if;
  items := coalesce(c.data->'items', '[]'::jsonb);
  if jsonb_typeof(items) <> 'array' then raise exception 'That isn''t in the pack'; end if;
  for i in 0 .. jsonb_array_length(items) - 1 loop
    if items->i->>'id' = entry then
      hit := true;
      q := coalesce(nullif(items->i->>'qty', '')::int, 1);
      if q > 1 then items := jsonb_set(items, array[i::text, 'qty'], to_jsonb(q - 1));
      else items := items - i; end if;
      exit;
    end if;
  end loop;
  if not hit then raise exception 'That isn''t in the pack any more'; end if;
  update public.characters set data = jsonb_set(data, '{items}', items), updated_at = now() where id = ch;
  insert into public.character_recipes (character_id, item_id, how) values (ch, item, how_k);
end $$;
revoke all on function public.recipe_teach(uuid, text, text), public.recipe_forget(uuid, text), public.recipe_learn(uuid, text, text, text) from public, anon;
grant execute on function public.recipe_teach(uuid, text, text), public.recipe_forget(uuid, text), public.recipe_learn(uuid, text, text, text) to authenticated;

-- ============================================================================================================
-- Embers, the tavern card game (Party → Embers, embers.js). The cards are in content/cards.json; legend cards are
-- made by the DM here (ember_legends) and seen by players only once someone in their campaign owns one.
-- Each character has a collection (ember_cards) and a deck (ember_decks). House players (ember_npcs) are set up by the
-- DM; a game against one runs in the browser and its result is settled by ember_npc_end. A game between two players
-- keeps each round's cards hidden until both have played (ember_moves); both browsers work out the round the same way
-- and report it, and when the reports agree the game settles (stakes, a wagered card). Everything is logged for the DM.
-- ============================================================================================================
create table if not exists public.ember_cards (
  character_id uuid not null references public.characters(id) on delete cascade,
  card         text not null check (length(card) between 1 and 60),
  n            int not null default 1 check (n between 0 and 99),
  primary key (character_id, card)
);
create table if not exists public.ember_decks (
  character_id uuid primary key references public.characters(id) on delete cascade,
  cards        jsonb not null default '[]'::jsonb check (jsonb_typeof(cards) = 'array' and jsonb_array_length(cards) <= 20),
  updated_at   timestamptz not null default now()
);
create table if not exists public.ember_legends (
  key        text primary key check (key ~ '^L-[a-z0-9-]{1,40}$'),
  name       text not null check (length(trim(name)) between 1 and 60),
  suit       text not null check (suit in ('blades', 'coins', 'flames', 'stars')),
  power      int not null check (power between 0 and 9),
  abilities  jsonb not null default '[]'::jsonb check (jsonb_typeof(abilities) = 'array' and jsonb_array_length(abilities) <= 3),
  flavour    text check (flavour is null or length(flavour) <= 300),
  created_at timestamptz not null default now()
);
create table if not exists public.ember_npcs (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 60),
  skill       int not null default 1 check (skill between 0 and 3),
  suit        text check (suit is null or suit in ('blades', 'coins', 'flames', 'stars')),
  max_cp      bigint not null default 0 check (max_cp between 0 and 100000000),
  cards       boolean not null default false,
  faction_id  uuid references public.atlas(id) on delete set null,
  note        text check (note is null or length(note) <= 300),
  hidden      boolean not null default false,
  created_at  timestamptz not null default now()
);
create table if not exists public.ember_games (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  a_ch        uuid not null references public.characters(id) on delete cascade,
  b_ch        uuid not null references public.characters(id) on delete cascade,
  a_deck      jsonb,
  b_deck      jsonb,
  stake_cp    bigint not null default 0 check (stake_cp between 0 and 100000000),
  cards       boolean not null default false,
  a_card      text check (a_card is null or length(a_card) <= 60),
  b_card      text check (b_card is null or length(b_card) <= 60),
  status      text not null default 'asked' check (status in ('asked', 'playing', 'done', 'declined', 'withdrawn', 'disputed')),
  winner      text check (winner is null or winner in ('a', 'b', 'draw')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists ember_games_campaign_idx on public.ember_games(campaign_id, status);
create table if not exists public.ember_moves (
  game_id   uuid not null references public.ember_games(id) on delete cascade,
  round     int not null check (round between 1 and 5),
  side      text not null check (side in ('a', 'b')),
  lanes     jsonb not null check (jsonb_typeof(lanes) = 'array' and jsonb_array_length(lanes) = 3),
  report    text check (report is null or report in ('a', 'b', 'draw')),
  at        timestamptz not null default now(),
  primary key (game_id, round, side)
);
create table if not exists public.ember_log (
  id           bigserial primary key,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid references public.characters(id) on delete set null,
  text         text not null check (length(text) <= 400),
  amount_cp    bigint not null default 0,
  created_at   timestamptz not null default now()
);
create index if not exists ember_log_campaign_idx on public.ember_log(campaign_id, id desc);

alter table public.ember_cards enable row level security;
alter table public.ember_decks enable row level security;
alter table public.ember_legends enable row level security;
alter table public.ember_npcs enable row level security;
alter table public.ember_games enable row level security;
alter table public.ember_moves enable row level security;
alter table public.ember_log enable row level security;
revoke all on public.ember_cards, public.ember_decks, public.ember_legends, public.ember_npcs, public.ember_games, public.ember_moves, public.ember_log from anon;
revoke insert, update, delete on public.ember_cards, public.ember_decks, public.ember_games, public.ember_moves, public.ember_log from authenticated;
grant select on public.ember_cards, public.ember_decks, public.ember_legends, public.ember_npcs, public.ember_games, public.ember_moves, public.ember_log to authenticated;
grant insert, update, delete on public.ember_legends, public.ember_npcs to authenticated;
grant usage, select on sequence public.ember_log_id_seq to authenticated;

-- a character in a campaign this person plays in (or the DM)
create or replace function public._ember_party(ch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.characters c where c.id = ch and (c.owner_id = auth.uid() or (c.campaign_id is not null and public.is_member(c.campaign_id))))
$$;
drop policy if exists "ember cards: party" on public.ember_cards;
create policy "ember cards: party" on public.ember_cards for select to authenticated using (public._ember_party(character_id));
drop policy if exists "ember decks: party" on public.ember_decks;
create policy "ember decks: party" on public.ember_decks for select to authenticated using (public._ember_party(character_id));
drop policy if exists "ember legends: DM, or once owned" on public.ember_legends;
create policy "ember legends: DM, or once owned" on public.ember_legends for select to authenticated
  using (public.is_admin() or exists (select 1 from public.ember_cards e where e.card = key and e.n > 0 and public._ember_party(e.character_id)));
drop policy if exists "ember legends: DM writes" on public.ember_legends;
create policy "ember legends: DM writes" on public.ember_legends for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "ember npcs: the party" on public.ember_npcs;
create policy "ember npcs: the party" on public.ember_npcs for select to authenticated using (public.is_admin() or (not hidden and public.is_member(campaign_id)));
drop policy if exists "ember npcs: DM writes" on public.ember_npcs;
create policy "ember npcs: DM writes" on public.ember_npcs for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "ember games: the party" on public.ember_games;
create policy "ember games: the party" on public.ember_games for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
-- your own cards for a round, and the other side's once both have played (counted outside the policy, which can't
-- read its own table)
create or replace function public._ember_both(g uuid, rnd int) returns boolean
language sql stable security definer set search_path = public as $$
  select (select count(*) from public.ember_moves where game_id = g and round = rnd) = 2
$$;
revoke all on function public._ember_both(uuid, int) from public, anon;
grant execute on function public._ember_both(uuid, int) to authenticated;
drop policy if exists "ember moves: yours, or both played" on public.ember_moves;
create policy "ember moves: yours, or both played" on public.ember_moves for select to authenticated using (
  public.is_admin()
  or exists (select 1 from public.ember_games g join public.characters c on c.id = case when side = 'a' then g.a_ch else g.b_ch end where g.id = game_id and c.owner_id = auth.uid())
  or (public._ember_both(game_id, round)
      and exists (select 1 from public.ember_games g where g.id = game_id and public.is_member(g.campaign_id))));
drop policy if exists "ember log: own or DM" on public.ember_log;
create policy "ember log: own or DM" on public.ember_log for select to authenticated
  using (public.is_admin() or exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid()));

create or replace function public._ember_own(ch uuid) returns public.characters
language plpgsql stable security definer set search_path = public as $$
declare c public.characters;
begin
  select * into c from public.characters where id = ch;
  if not found or not (c.owner_id = auth.uid() or public.is_admin()) then raise exception 'That character isn''t yours'; end if;
  if c.campaign_id is null then raise exception 'Put the character in a campaign first'; end if;
  return c;
end $$;
create or replace function public._ember_add(ch uuid, card_k text, d int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if d > 0 then
    insert into public.ember_cards (character_id, card, n) values (ch, card_k, least(99, d))
    on conflict (character_id, card) do update set n = least(99, public.ember_cards.n + d);
  elsif d < 0 then
    update public.ember_cards set n = greatest(0, n + d) where character_id = ch and card = card_k;
    delete from public.ember_cards where character_id = ch and card = card_k and n = 0;
  end if;
end $$;
create or replace function public._ember_log(c uuid, ch uuid, t text, cp bigint default 0) returns void
language sql security definer set search_path = public as $$
  insert into public.ember_log (campaign_id, character_id, text, amount_cp) values (c, ch, left(t, 400), coalesce(cp, 0))
$$;
revoke all on function public._ember_party(uuid), public._ember_own(uuid), public._ember_add(uuid, text, int), public._ember_log(uuid, uuid, text, bigint) from public, anon;
grant execute on function public._ember_party(uuid) to authenticated;

-- a character's first deck: once, only while they have no cards, ordinary cards only
create or replace function public.ember_starter(ch uuid, keys text[]) returns void
language plpgsql security definer set search_path = public as $$
declare c public.characters; k text;
begin
  c := public._ember_own(ch);
  if not public._card_game_open(c.campaign_id, 'embers') then raise exception 'Embers isn''t open in this campaign yet'; end if;
  if exists (select 1 from public.ember_cards where character_id = ch) then raise exception 'They already have cards'; end if;
  if coalesce(array_length(keys, 1), 0) not between 1 and 20 then raise exception 'A starter deck is 20 cards'; end if;
  foreach k in array keys loop
    if k like 'L-%' or length(k) > 60 then raise exception 'Not a starter card'; end if;
    perform public._ember_add(ch, k, 1);
  end loop;
  if exists (select 1 from public.ember_cards where character_id = ch and n > 2) then raise exception 'At most two of a card in a starter deck'; end if;
  insert into public.ember_decks (character_id, cards) values (ch, to_jsonb(keys)) on conflict (character_id) do update set cards = excluded.cards, updated_at = now();
  perform public._ember_log(c.campaign_id, ch, format('%s took a starter deck', c.name));
end $$;
-- a pack of cards, paid from the character's purse (the cards are logged for the DM)
create or replace function public.ember_pack(ch uuid, keys text[], price_cp bigint) returns void
language plpgsql security definer set search_path = public as $$
declare c public.characters; k text;
begin
  c := public._ember_own(ch);
  if not public._card_game_open(c.campaign_id, 'embers') then raise exception 'Embers isn''t open in this campaign yet'; end if;
  if coalesce(array_length(keys, 1), 0) not between 1 and 10 then raise exception 'A pack is up to 10 cards'; end if;
  if coalesce(price_cp, 0) < 10000 then raise exception 'A pack costs at least 1 gp'; end if;
  perform public._money_lock(c.campaign_id);
  if public._money_balance(c.campaign_id, ch) < price_cp then
    raise exception 'Not enough in this purse for a pack (it has %)', public._money_fmt(public._money_balance(c.campaign_id, ch));
  end if;
  insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason) values (c.campaign_id, ch, -price_cp, 'spend', 'A pack of Embers cards');
  foreach k in array keys loop
    if k like 'L-%' or length(k) > 60 then raise exception 'Legend cards don''t come in packs'; end if;
    perform public._ember_add(ch, k, 1);
  end loop;
  perform public._ember_log(c.campaign_id, ch, format('%s bought a pack: %s', c.name, array_to_string(keys, ', ')), -price_cp);
end $$;
-- the DM gives (or takes) cards, legends included
create or replace function public.ember_give(ch uuid, card_k text, d int) returns void
language plpgsql security definer set search_path = public as $$
declare c public.characters;
begin
  if not public.is_admin() then raise exception 'Only the DM can give cards'; end if;
  select * into c from public.characters where id = ch;
  if not found or c.campaign_id is null then raise exception 'That character isn''t in a campaign'; end if;
  if coalesce(trim(card_k), '') = '' or length(card_k) > 60 or coalesce(d, 0) = 0 or abs(d) > 20 then raise exception 'Choose the card and how many'; end if;
  perform public._ember_add(ch, card_k, d);
  perform public._ember_log(c.campaign_id, ch, format('The DM %s %s %s', case when d > 0 then 'gave' else 'took' end, abs(d), card_k));
end $$;
-- save a deck: up to 20 cards the character owns
create or replace function public.ember_deck_save(ch uuid, keys text[]) returns void
language plpgsql security definer set search_path = public as $$
declare c public.characters; r record;
begin
  c := public._ember_own(ch);
  if not public._card_game_open(c.campaign_id, 'embers') then raise exception 'Embers isn''t open in this campaign yet'; end if;
  if coalesce(array_length(keys, 1), 0) > 20 then raise exception 'A deck is at most 20 cards'; end if;
  for r in select k, count(*) as n from unnest(coalesce(keys, '{}')) as k group by k loop
    if coalesce((select n from public.ember_cards where character_id = ch and card = r.k), 0) < r.n then raise exception 'They don''t have % of %', r.n, r.k; end if;
  end loop;
  insert into public.ember_decks (character_id, cards) values (ch, to_jsonb(coalesce(keys, '{}'))) on conflict (character_id) do update set cards = excluded.cards, updated_at = now();
end $$;
-- the end of a game against a house player: coin and an optional card change hands; being caught cheating is logged
create or replace function public.ember_npc_end(npc uuid, ch uuid, result text, stake bigint, my_card text, their_card text, caught boolean, summary text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.characters; n public.ember_npcs; amt bigint := 0; nm text := 'A stranger';
begin
  c := public._ember_own(ch);
  if not public._card_game_open(c.campaign_id, 'embers') then raise exception 'Embers isn''t open in this campaign yet'; end if;
  if result not in ('win', 'loss', 'draw') then raise exception 'Win, loss or draw'; end if;
  if npc is not null then
    select * into n from public.ember_npcs where id = npc and campaign_id = c.campaign_id;
    if not found then raise exception 'That house player isn''t at this table'; end if;
    nm := n.name;
    if coalesce(stake, 0) < 0 or coalesce(stake, 0) > n.max_cp then raise exception 'They won''t play for that much'; end if;
    if (my_card is not null or their_card is not null) and not n.cards then raise exception 'They don''t wager cards'; end if;
  elsif coalesce(stake, 0) <> 0 or my_card is not null or their_card is not null then raise exception 'A stranger plays just for fun';
  end if;
  perform public._money_lock(c.campaign_id);
  if result = 'loss' and coalesce(stake, 0) > 0 then
    amt := -least(stake, greatest(0, public._money_balance(c.campaign_id, ch)));
  elsif result = 'win' and coalesce(stake, 0) > 0 then amt := stake;
  end if;
  if amt <> 0 then
    insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason) values (c.campaign_id, ch, amt, 'adjust', left(format('Embers with %s', nm), 200));
  end if;
  if result = 'loss' and my_card is not null then
    if coalesce((select e.n from public.ember_cards e where e.character_id = ch and e.card = my_card), 0) < 1 then raise exception 'They don''t have that card to lose'; end if;
    perform public._ember_add(ch, my_card, -1);
  elsif result = 'win' and their_card is not null then
    if their_card like 'L-%' then raise exception 'House players don''t wager legend cards'; end if;
    perform public._ember_add(ch, their_card, 1);
  end if;
  perform public._ember_log(c.campaign_id, ch, format('%s %s at Embers with %s%s%s%s', c.name,
    case result when 'win' then 'won' when 'loss' then 'lost' else 'drew' end, nm,
    case when amt <> 0 then format(' (%s%s)', case when amt > 0 then '+' else '−' end, public._money_fmt(abs(amt))) else '' end,
    case when result = 'win' and their_card is not null then format(', and won their %s', their_card) when result = 'loss' and my_card is not null then format(', and lost their %s', my_card) else '' end,
    case when caught then format('. Caught cheating%s', case when n.faction_id is not null then format(' (the house: %s)', (select name from public.atlas where id = n.faction_id)) else '' end) else '' end
    || coalesce('. ' || nullif(left(summary, 120), ''), '')), amt);
end $$;

-- a game between two players' characters
create or replace function public.ember_challenge(me uuid, them uuid, stake bigint, cards_on boolean, my_card text) returns uuid
language plpgsql security definer set search_path = public as $$
declare a public.characters; b public.characters; g uuid;
begin
  a := public._ember_own(me);
  if not public._card_game_open(a.campaign_id, 'embers') then raise exception 'Embers isn''t open in this campaign yet'; end if;
  select * into b from public.characters where id = them;
  if not found or b.campaign_id is distinct from a.campaign_id then raise exception 'Challenge someone in the same campaign'; end if;
  if b.id = a.id then raise exception 'Choose someone else'; end if;
  if coalesce(stake, 0) < 0 or stake > 100000000 then raise exception 'Choose a stake'; end if;
  if coalesce(stake, 0) > 0 and public._money_balance(a.campaign_id, me) < stake then raise exception 'Not enough in this purse to cover the stake'; end if;
  if cards_on and (my_card is null or coalesce((select n from public.ember_cards where character_id = me and card = my_card), 0) < 1) then raise exception 'Choose a card of yours to wager'; end if;
  if (select jsonb_array_length(cards) from public.ember_decks where character_id = me) is distinct from 20 then raise exception 'Build a deck of 20 cards first'; end if;
  insert into public.ember_games (campaign_id, a_ch, b_ch, a_deck, stake_cp, cards, a_card)
  values (a.campaign_id, me, them, (select cards from public.ember_decks where character_id = me), coalesce(stake, 0), coalesce(cards_on, false), case when cards_on then my_card end)
  returning id into g;
  perform public._ember_log(a.campaign_id, me, format('%s challenged %s to Embers', a.name, b.name));
  return g;
end $$;
create or replace function public.ember_answer(g uuid, yes boolean, my_card text) returns void
language plpgsql security definer set search_path = public as $$
declare x public.ember_games; b public.characters;
begin
  select * into x from public.ember_games where id = g for update;
  if not found or x.status <> 'asked' then raise exception 'That challenge isn''t open'; end if;
  if not yes then
    if exists (select 1 from public.characters where id = x.a_ch and owner_id = auth.uid()) then update public.ember_games set status = 'withdrawn', updated_at = now() where id = g; return; end if;
    b := public._ember_own(x.b_ch);
    update public.ember_games set status = 'declined', updated_at = now() where id = g; return;
  end if;
  b := public._ember_own(x.b_ch);
  if x.stake_cp > 0 and public._money_balance(x.campaign_id, x.b_ch) < x.stake_cp then raise exception 'Not enough in this purse to cover the stake'; end if;
  if x.cards and (my_card is null or coalesce((select n from public.ember_cards where character_id = x.b_ch and card = my_card), 0) < 1) then raise exception 'Choose a card of yours to wager'; end if;
  if (select jsonb_array_length(cards) from public.ember_decks where character_id = x.b_ch) is distinct from 20 then raise exception 'Build a deck of 20 cards first'; end if;
  update public.ember_games set status = 'playing', b_deck = (select cards from public.ember_decks where character_id = x.b_ch), b_card = case when x.cards then my_card end, updated_at = now() where id = g;
end $$;
-- one side's cards for a round: in their deck, not more of a card than the deck holds over the game, at most 4
create or replace function public.ember_place(g uuid, rnd int, lanes jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare x public.ember_games; s text; deck jsonb; r record; used int; total int := 0; i int;
begin
  select * into x from public.ember_games where id = g;
  if not found or x.status <> 'playing' then raise exception 'That game isn''t being played'; end if;
  if exists (select 1 from public.characters where id = x.a_ch and owner_id = auth.uid()) then s := 'a';
  elsif exists (select 1 from public.characters where id = x.b_ch and owner_id = auth.uid()) then s := 'b';
  else raise exception 'You''re not playing in this game'; end if;
  if rnd is null or rnd < 1 or rnd > 5 then raise exception 'Not a round'; end if;
  if jsonb_typeof(lanes) = 'object' then lanes := lanes->'l'; end if;   -- sent as { l: [[…], […], […]] }
  if exists (select 1 from public.ember_moves where game_id = g and round = rnd and side = s) then raise exception 'You''ve played this round'; end if;
  if rnd > 1 and (select count(*) from public.ember_moves where game_id = g and round = rnd - 1) < 2 then raise exception 'The last round isn''t finished'; end if;
  if jsonb_typeof(lanes) <> 'array' or jsonb_array_length(lanes) <> 3 then raise exception 'Three lanes'; end if;
  for i in 0 .. 2 loop
    if jsonb_typeof(lanes->i) <> 'array' then raise exception 'Three lanes'; end if;
    total := total + jsonb_array_length(lanes->i);
  end loop;
  if total > 4 then raise exception 'At most four cards a round'; end if;
  deck := case when s = 'a' then x.a_deck else x.b_deck end;
  for r in select q.k, count(*) as n from (select jsonb_array_elements_text(l.value) as k from jsonb_array_elements(lanes) l) q group by q.k loop
    select count(*) into used from public.ember_moves m, jsonb_array_elements(m.lanes) l, jsonb_array_elements_text(l.value) k2 where m.game_id = g and m.side = s and k2.value = r.k;
    if (select count(*) from jsonb_array_elements_text(deck) d where d.value = r.k) < used + r.n then raise exception 'That card isn''t left in your deck'; end if;
  end loop;
  insert into public.ember_moves (game_id, round, side, lanes) values (g, rnd, s, lanes);
end $$;
-- each side reports who took the round; once both agree on enough rounds to end the game, it settles
create or replace function public.ember_report(g uuid, rnd int, who text) returns text
language plpgsql security definer set search_path = public as $$
declare x public.ember_games; s text; aw int; bw int; played int; agreed int; fin text; amt bigint; an text; bn text;
begin
  select * into x from public.ember_games where id = g for update;
  if not found then raise exception 'That game isn''t there'; end if;
  if x.status <> 'playing' then return x.status; end if;
  if exists (select 1 from public.characters where id = x.a_ch and owner_id = auth.uid()) then s := 'a';
  elsif exists (select 1 from public.characters where id = x.b_ch and owner_id = auth.uid()) then s := 'b';
  else raise exception 'You''re not playing in this game'; end if;
  if who not in ('a', 'b', 'draw') then raise exception 'a, b or draw'; end if;
  update public.ember_moves set report = who where game_id = g and round = rnd and side = s;
  if exists (select 1 from public.ember_moves m1 join public.ember_moves m2 on m2.game_id = m1.game_id and m2.round = m1.round and m2.side = 'b'
             where m1.game_id = g and m1.side = 'a' and m1.report is not null and m2.report is not null and m1.report <> m2.report) then
    update public.ember_games set status = 'disputed', updated_at = now() where id = g;
    perform public._ember_log(x.campaign_id, x.a_ch, 'An Embers game ended in a dispute: the two tables saw different results');
    return 'disputed';
  end if;
  select count(*) filter (where m1.report = 'a'), count(*) filter (where m1.report = 'b'), count(*) into aw, bw, agreed
  from public.ember_moves m1 join public.ember_moves m2 on m2.game_id = m1.game_id and m2.round = m1.round and m2.side = 'b'
  where m1.game_id = g and m1.side = 'a' and m1.report is not null and m1.report = m2.report;
  if aw >= 2 then fin := 'a'; elsif bw >= 2 then fin := 'b'; elsif agreed >= 5 then fin := case when aw > bw then 'a' when bw > aw then 'b' else 'draw' end; end if;
  if fin is null then return 'playing'; end if;
  update public.ember_games set status = 'done', winner = fin, updated_at = now() where id = g;
  select name into an from public.characters where id = x.a_ch; select name into bn from public.characters where id = x.b_ch;
  if fin <> 'draw' and x.stake_cp > 0 then
    perform public._money_lock(x.campaign_id);
    amt := least(x.stake_cp, greatest(0, public._money_balance(x.campaign_id, case when fin = 'a' then x.b_ch else x.a_ch end)));
    if amt > 0 then
      insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason) values
        (x.campaign_id, case when fin = 'a' then x.b_ch else x.a_ch end, -amt, 'adjust', left(format('Lost at Embers to %s', case when fin = 'a' then an else bn end), 200)),
        (x.campaign_id, case when fin = 'a' then x.a_ch else x.b_ch end, amt, 'adjust', left(format('Won at Embers against %s', case when fin = 'a' then bn else an end), 200));
    end if;
  end if;
  if fin <> 'draw' and x.cards then
    if fin = 'a' and x.b_card is not null and coalesce((select n from public.ember_cards where character_id = x.b_ch and card = x.b_card), 0) > 0 then
      perform public._ember_add(x.b_ch, x.b_card, -1); perform public._ember_add(x.a_ch, x.b_card, 1);
    elsif fin = 'b' and x.a_card is not null and coalesce((select n from public.ember_cards where character_id = x.a_ch and card = x.a_card), 0) > 0 then
      perform public._ember_add(x.a_ch, x.a_card, -1); perform public._ember_add(x.b_ch, x.a_card, 1);
    end if;
  end if;
  perform public._ember_log(x.campaign_id, case when fin = 'b' then x.b_ch else x.a_ch end,
    case when fin = 'draw' then format('%s and %s drew at Embers', an, bn) else format('%s beat %s at Embers', case when fin = 'a' then an else bn end, case when fin = 'a' then bn else an end) end
    || case when fin <> 'draw' and x.stake_cp > 0 then format(' (%s)', public._money_fmt(coalesce(amt, 0))) else '' end
    || case when fin <> 'draw' and x.cards then format(', and won their %s', case when fin = 'a' then x.b_card else x.a_card end) else '' end, coalesce(amt, 0));
  return 'done';
end $$;
revoke all on function public.ember_starter(uuid, text[]), public.ember_pack(uuid, text[], bigint), public.ember_give(uuid, text, int), public.ember_deck_save(uuid, text[]),
  public.ember_npc_end(uuid, uuid, text, bigint, text, text, boolean, text), public.ember_challenge(uuid, uuid, bigint, boolean, text), public.ember_answer(uuid, boolean, text),
  public.ember_place(uuid, int, jsonb), public.ember_report(uuid, int, text) from public, anon;
grant execute on function public.ember_starter(uuid, text[]), public.ember_pack(uuid, text[], bigint), public.ember_give(uuid, text, int), public.ember_deck_save(uuid, text[]),
  public.ember_npc_end(uuid, uuid, text, bigint, text, text, boolean, text), public.ember_challenge(uuid, uuid, bigint, boolean, text), public.ember_answer(uuid, boolean, text),
  public.ember_place(uuid, int, jsonb), public.ember_report(uuid, int, text) to authenticated;

-- ============================================================================================================
-- Fates, the push-your-luck card game (Party → Fates, fates.js; the deck is in content/fates.json). It uses the
-- Embers house players and log. A game against house players runs in the player's browser and fates_end settles it;
-- the DM can also run a table of several characters on one screen and fates_table_end settles that.
-- ============================================================================================================
create or replace function public.fates_end(npcs uuid[], ch uuid, result text, stake bigint, caught boolean, summary text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.characters; k int := coalesce(cardinality(npcs), 0); hits int; top bigint; nm text := 'strangers'; amt bigint := 0;
begin
  c := public._ember_own(ch);
  if not public._card_game_open(c.campaign_id, 'fates') then raise exception 'Fates isn''t open in this campaign yet'; end if;
  if result not in ('win', 'loss', 'draw') then raise exception 'Win, loss or draw'; end if;
  if coalesce(stake, 0) < 0 then raise exception 'A stake can''t be below nothing'; end if;
  if k > 5 then raise exception 'Five house players at most'; end if;
  if k > 0 then
    select count(*), min(max_cp), string_agg(name, ', ' order by name) into hits, top, nm
      from public.ember_npcs where id = any(npcs) and campaign_id = c.campaign_id;
    if hits <> k then raise exception 'One of those house players isn''t at this table'; end if;
    if coalesce(stake, 0) > top then raise exception 'They won''t all play for that much'; end if;
  elsif coalesce(stake, 0) <> 0 then raise exception 'Strangers play just for fun';
  end if;
  perform public._money_lock(c.campaign_id);
  if result = 'loss' and coalesce(stake, 0) > 0 then amt := -least(stake, greatest(0, public._money_balance(c.campaign_id, ch)));
  elsif result = 'win' and coalesce(stake, 0) > 0 then amt := stake * k;
  end if;
  if amt <> 0 then
    insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason) values (c.campaign_id, ch, amt, 'adjust', left(format('Fates with %s', nm), 200));
  end if;
  perform public._ember_log(c.campaign_id, ch, format('%s %s at Fates with %s%s%s', c.name,
    case result when 'win' then 'won' when 'loss' then 'lost' else 'drew' end, nm,
    case when amt <> 0 then format(' (%s%s)', case when amt > 0 then '+' else '−' end, public._money_fmt(abs(amt))) else '' end,
    case when caught then '. Caught cheating' else '' end) || coalesce('. ' || nullif(left(summary, 120), ''), ''), amt);
end $$;

-- the DM's table: several characters (and perhaps house players) on one screen. result: 'char' (winner is one of the
-- characters), 'house' (a house player won: every character pays the stake) or 'draw' (nobody pays).
create or replace function public.fates_table_end(camp uuid, chars uuid[], result text, winner uuid, stake bigint, summary text) returns void
language plpgsql security definer set search_path = public as $$
declare k int := coalesce(cardinality(chars), 0); x public.characters; paid bigint := 0; amt bigint; wn text; names text;
begin
  if not public.is_admin() then raise exception 'Only the DM settles a table'; end if;
  if result not in ('char', 'house', 'draw') then raise exception 'A character, the house or a draw'; end if;
  if coalesce(stake, 0) < 0 then raise exception 'A stake can''t be below nothing'; end if;
  if k < 1 or k > 6 then raise exception 'One to six characters'; end if;
  if (select count(distinct id) from public.characters where id = any(chars) and campaign_id = camp) <> k then raise exception 'Every character must be in this campaign'; end if;
  if result = 'char' and not (winner = any(chars)) then raise exception 'The winner must be at the table'; end if;
  select string_agg(name, ', ' order by name) into names from public.characters where id = any(chars);
  perform public._money_lock(camp);
  if result <> 'draw' and coalesce(stake, 0) > 0 then
    for x in select * from public.characters where id = any(chars) and (result = 'house' or id <> winner) loop
      amt := least(stake, greatest(0, public._money_balance(camp, x.id)));
      if amt > 0 then
        insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason) values (camp, x.id, -amt, 'adjust', 'Lost at Fates');
        paid := paid + amt;
      end if;
    end loop;
    if result = 'char' and paid > 0 then
      insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason) values (camp, winner, paid, 'adjust', 'Won at Fates');
    end if;
  end if;
  select name into wn from public.characters where id = winner;
  perform public._ember_log(camp, case when result = 'char' then winner end,
    case result when 'char' then format('%s won a table of Fates (%s)', wn, names) when 'house' then format('The house won a table of Fates against %s', names) else format('A table of Fates ended in a draw (%s)', names) end
    || case when result <> 'draw' and paid > 0 then format(', %s changed hands', public._money_fmt(paid)) else '' end
    || coalesce('. ' || nullif(left(summary, 120), ''), ''), paid);
end $$;
revoke all on function public.fates_end(uuid[], uuid, text, bigint, boolean, text), public.fates_table_end(uuid, uuid[], text, uuid, bigint, text) from public, anon;
grant execute on function public.fates_end(uuid[], uuid, text, bigint, boolean, text), public.fates_table_end(uuid, uuid[], text, uuid, bigint, text) to authenticated;


-- ============================================================================================================
-- Masks, the bluffing card game (Party → Masks, masks.js; the deck is in content/masks.json). Played against the
-- Embers house players (or strangers) in the player's browser; masks_end settles it, as fates_end does for Fates.
-- ============================================================================================================
create or replace function public.masks_end(npcs uuid[], ch uuid, result text, stake bigint, caught boolean, summary text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.characters; k int := coalesce(cardinality(npcs), 0); hits int; top bigint; nm text := 'strangers'; amt bigint := 0;
begin
  c := public._ember_own(ch);
  if not public._card_game_open(c.campaign_id, 'masks') then raise exception 'Masks isn''t open in this campaign yet'; end if;
  if result not in ('win', 'loss', 'draw') then raise exception 'Win, loss or draw'; end if;
  if coalesce(stake, 0) < 0 then raise exception 'A stake can''t be below nothing'; end if;
  if k > 5 then raise exception 'Five house players at most'; end if;
  if k > 0 then
    select count(*), min(max_cp), string_agg(name, ', ' order by name) into hits, top, nm
      from public.ember_npcs where id = any(npcs) and campaign_id = c.campaign_id;
    if hits <> k then raise exception 'One of those house players isn''t at this table'; end if;
    if coalesce(stake, 0) > top then raise exception 'They won''t all play for that much'; end if;
  elsif coalesce(stake, 0) <> 0 then raise exception 'Strangers play just for fun';
  end if;
  perform public._money_lock(c.campaign_id);
  if result = 'loss' and coalesce(stake, 0) > 0 then amt := -least(stake, greatest(0, public._money_balance(c.campaign_id, ch)));
  elsif result = 'win' and coalesce(stake, 0) > 0 then amt := stake * k;
  end if;
  if amt <> 0 then
    insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason) values (c.campaign_id, ch, amt, 'adjust', left(format('Masks with %s', nm), 200));
  end if;
  perform public._ember_log(c.campaign_id, ch, format('%s %s at Masks with %s%s%s', c.name,
    case result when 'win' then 'won' when 'loss' then 'lost' else 'drew' end, nm,
    case when amt <> 0 then format(' (%s%s)', case when amt > 0 then '+' else '−' end, public._money_fmt(abs(amt))) else '' end,
    case when caught then '. Caught cheating' else '' end) || coalesce('. ' || nullif(left(summary, 120), ''), ''), amt);
end $$;
revoke all on function public.masks_end(uuid[], uuid, text, bigint, boolean, text) from public, anon;
grant execute on function public.masks_end(uuid[], uuid, text, bigint, boolean, text) to authenticated;

-- ============================================================================================================
-- Card games the DM has revealed (Embers, Fates, Masks, Blackjack, Poker). Each is hidden from a campaign's players until the DM
-- shows it there; the games' own functions refuse players until then.
-- ============================================================================================================
create table if not exists public.card_games (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  game        text not null check (game in ('embers', 'fates', 'masks', 'blackjack', 'poker')),
  revealed    boolean not null default false,
  updated_at  timestamptz not null default now(),
  primary key (campaign_id, game)
);
-- a database made before Blackjack and Poker: widen the list of games
alter table public.card_games drop constraint if exists card_games_game_check;
alter table public.card_games add constraint card_games_game_check check (game in ('embers', 'fates', 'masks', 'blackjack', 'poker'));
alter table public.card_games enable row level security;
drop policy if exists "who can see" on public.card_games;
create policy "who can see" on public.card_games for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
revoke all on public.card_games from anon;
grant select on public.card_games to authenticated;
create or replace function public._card_game_open(camp uuid, g text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.card_games where campaign_id = camp and game = g and revealed)
$$;
create or replace function public.card_game_reveal(camp uuid, g text, show boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the DM reveals a game'; end if;
  if g not in ('embers', 'fates', 'masks', 'blackjack', 'poker') then raise exception 'No such game'; end if;
  if not exists (select 1 from public.campaigns where id = camp) then raise exception 'No such campaign'; end if;
  insert into public.card_games (campaign_id, game, revealed, updated_at) values (camp, g, coalesce(show, false), now())
  on conflict (campaign_id, game) do update set revealed = excluded.revealed, updated_at = now();
end $$;
revoke all on function public._card_game_open(uuid, text), public.card_game_reveal(uuid, text, boolean) from public, anon;
grant execute on function public._card_game_open(uuid, text), public.card_game_reveal(uuid, text, boolean) to authenticated;

-- ============================================================================================================
-- Blackjack and Poker (Party → Card games, classic.js). Played like Fates: against the Embers house players (or
-- strangers, for fun) in the player's browser, each staked hand settled as it ends by classic_end; or at the DM's
-- table of several characters, settled by classic_table_end. net is what the character won (or, below nothing, lost)
-- on the hand, in cp. At Blackjack the one house player named is the dealer, who covers the stake; a hand can win
-- or lose four stakes at most (split and doubled). At Poker the stake is the small bet; a hand can lose 18 stakes at
-- most (three bets a round, big bets on the turn and river), and win that from each other player.
-- ============================================================================================================
create or replace function public.classic_end(g text, npcs uuid[], ch uuid, net bigint, stake bigint, caught boolean, summary text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.characters; k int := coalesce(cardinality(npcs), 0); hits int; top bigint; nm text; amt bigint := 0; gn text; lose bigint; win bigint;
begin
  if g not in ('blackjack', 'poker') then raise exception 'No such game'; end if;
  gn := initcap(g);
  nm := case when g = 'blackjack' then 'the tavern''s dealer' else 'strangers' end;
  c := public._ember_own(ch);
  if not public._card_game_open(c.campaign_id, g) then raise exception '% isn''t open in this campaign yet', gn; end if;
  net := coalesce(net, 0); stake := coalesce(stake, 0);
  if stake < 0 then raise exception 'A stake can''t be below nothing'; end if;
  if k > 5 then raise exception 'Five house players at most'; end if;
  if g = 'blackjack' and k > 1 then raise exception 'One dealer at a time'; end if;
  if k > 0 then
    select count(*), min(max_cp), string_agg(name, ', ' order by name) into hits, top, nm
      from public.ember_npcs where id = any(npcs) and campaign_id = c.campaign_id;
    if hits <> k then raise exception 'One of those house players isn''t at this table'; end if;
    if stake > top then raise exception 'They won''t all play for that much'; end if;
  elsif stake <> 0 or net <> 0 then raise exception 'Strangers play just for fun';
  end if;
  lose := case when g = 'blackjack' then 4 * stake else 18 * stake end;
  win := case when g = 'blackjack' then 4 * stake else 18 * stake * greatest(k, 1) end;
  if net > win or net < -lose then raise exception 'That''s more than one hand can win or lose'; end if;
  perform public._money_lock(c.campaign_id);
  if net < 0 then amt := -least(-net, greatest(0, public._money_balance(c.campaign_id, ch))); else amt := net; end if;
  if amt <> 0 then
    insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason) values (c.campaign_id, ch, amt, 'adjust', left(format('%s with %s', gn, nm), 200));
  end if;
  perform public._ember_log(c.campaign_id, ch, format('%s %s at %s with %s%s%s', c.name,
    case when net > 0 then 'won' when net < 0 then 'lost' else 'played' end, gn, nm,
    case when amt <> 0 then format(' (%s%s)', case when amt > 0 then '+' else '−' end, public._money_fmt(abs(amt))) else '' end,
    case when caught then '. Caught cheating' else '' end) || coalesce('. ' || nullif(left(summary, 160), ''), ''), amt);
end $$;

create or replace function public.classic_table_end(camp uuid, g text, chars uuid[], nets bigint[], stake bigint, summary text) returns void
language plpgsql security definer set search_path = public as $$
declare k int := coalesce(cardinality(chars), 0); i int; x public.characters; amt bigint; moved bigint := 0; gn text; parts text[] := '{}';
begin
  if not public.is_admin() then raise exception 'Only the DM settles a table'; end if;
  if g not in ('blackjack', 'poker') then raise exception 'No such game'; end if;
  gn := initcap(g);
  stake := coalesce(stake, 0);
  if stake < 0 then raise exception 'A stake can''t be below nothing'; end if;
  if k < 1 or k > 6 then raise exception 'One to six characters'; end if;
  if coalesce(cardinality(nets), 0) <> k then raise exception 'One result for each character'; end if;
  if (select count(distinct id) from public.characters where id = any(chars) and campaign_id = camp) <> k then raise exception 'Every character must be in this campaign'; end if;
  perform public._money_lock(camp);
  for i in 1..k loop
    select * into x from public.characters where id = chars[i];
    amt := coalesce(nets[i], 0);
    if stake = 0 and amt <> 0 then raise exception 'A game for fun moves no money'; end if;
    if amt > (case when g = 'blackjack' then 4 else 18 * 5 end) * stake or amt < -(case when g = 'blackjack' then 4 else 18 end) * stake then
      raise exception 'That''s more than one hand can win or lose';
    end if;
    if amt < 0 then amt := -least(-amt, greatest(0, public._money_balance(camp, x.id))); end if;
    if amt <> 0 then
      insert into public.money_tx (campaign_id, character_id, amount_cp, kind, reason) values (camp, x.id, amt, 'adjust', format('%s at the DM''s table', gn));
      moved := moved + abs(amt);
    end if;
    parts := parts || (x.name || case when amt > 0 then ' +' || public._money_fmt(amt) when amt < 0 then ' −' || public._money_fmt(-amt) else '' end);
  end loop;
  perform public._ember_log(camp, null, format('A table of %s: %s', gn, array_to_string(parts, ', ')) || coalesce('. ' || nullif(left(summary, 160), ''), ''), moved);
end $$;
revoke all on function public.classic_end(text, uuid[], uuid, bigint, bigint, boolean, text), public.classic_table_end(uuid, text, uuid[], bigint[], bigint, text) from public, anon;
grant execute on function public.classic_end(text, uuid[], uuid, bigint, bigint, boolean, text), public.classic_table_end(uuid, text, uuid[], bigint[], bigint, text) to authenticated;

-- ============================================================================================================
-- Draw a card (Party → Card games → Draw a card, draw.js): the Trickster's deck. Each character has one 52-card
-- deck, kept here so a draw can't be picked. Cards are 0…51: suit = card / 13 (hearts, diamonds, clubs, spades),
-- rank = card % 13 + 2 (14 the ace). A draw takes cards off the top and lands in the dice log like a roll; the total
-- is the damage (number cards their number, picture cards 15, aces 20). An ace's random effect is picked here too.
-- Cards stay out until the deck is shuffled back (trick_shuffle, after a short rest).
-- ============================================================================================================
create table if not exists public.trick_decks (
  character_id uuid primary key references public.characters(id) on delete cascade,
  cards        int[] not null,
  updated_at   timestamptz not null default now()
);
alter table public.trick_decks enable row level security;
drop policy if exists "owner or dm reads" on public.trick_decks;
create policy "owner or dm reads" on public.trick_decks for select to authenticated
  using (public.is_admin() or exists (select 1 from public.characters x where x.id = character_id and x.owner_id = auth.uid()));
revoke all on public.trick_decks from anon;
revoke insert, update, delete on public.trick_decks from authenticated;
grant select on public.trick_decks to authenticated;

create or replace function public.trick_draw(ch uuid, n int, what text default 'Drew a card') returns public.rolls
language plpgsql security definer set search_path = public as $$
declare c public.characters; d int[]; got int[]; k int; r int; total int := 0; names jsonb := '[]'::jsonb; extra jsonb := '[]'::jsonb; row public.rolls;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into c from public.characters where id = ch;
  if not found or not (c.owner_id = auth.uid() or public.is_admin()) then raise exception 'That character isn''t yours'; end if;
  if c.campaign_id is null then raise exception 'Put the character in a campaign first'; end if;
  if n is null or n < 1 or n > 52 then raise exception 'Draw 1 to 52 cards'; end if;
  select cards into d from public.trick_decks where character_id = ch for update;
  if not found then
    d := (select array_agg(x order by random()) from generate_series(0, 51) x);
    insert into public.trick_decks (character_id, cards) values (ch, d);
  end if;
  if coalesce(cardinality(d), 0) < n then
    raise exception 'Only % card(s) left in the deck. Shuffle it back after a short rest.', coalesce(cardinality(d), 0);
  end if;
  got := d[1:n];
  d := coalesce(d[n + 1:52], '{}');
  foreach k in array got loop
    r := k % 13 + 2;
    total := total + case when r = 14 then 20 when r >= 11 then 15 else r end;
    names := names || to_jsonb((case when r <= 10 then r::text else (array['J', 'Q', 'K', 'A'])[r - 10] end) || (array['♥', '♦', '♣', '♠'])[k / 13 + 1]);
    extra := extra || case when r = 14 then to_jsonb(floor(random() * 4)::int) else 'null'::jsonb end;
  end loop;
  update public.trick_decks set cards = d, updated_at = now() where character_id = ch;
  insert into public.rolls (campaign_id, character_id, user_id, who, what, total, detail)
  values (c.campaign_id, ch, auth.uid(), left(c.name, 80), left(coalesce(nullif(trim(what), ''), 'Drew a card'), 120), total,
    jsonb_build_object('cards', names, 'codes', to_jsonb(got), 'extra', extra, 'left', cardinality(d)))
  returning * into row;
  return row;
end $$;
create or replace function public.trick_shuffle(ch uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.characters where id = ch and (owner_id = auth.uid() or public.is_admin())) then raise exception 'That character isn''t yours'; end if;
  delete from public.trick_decks where character_id = ch;
end $$;
revoke all on function public.trick_draw(uuid, int, text), public.trick_shuffle(uuid) from public, anon;
grant execute on function public.trick_draw(uuid, int, text), public.trick_shuffle(uuid) to authenticated;


-- ============================================================================================================
-- Character history and undo. Every change to a saved sheet (characters.data) and to its live sheet at the table
-- (character_play.data) is kept here as it was before the change: who made it and when. The level a sheet was at is
-- kept for good when it levels up (keep); otherwise the latest 150 of each kind are kept per character.
-- history_restore puts a character back as it was, and is itself kept, so a restore can be undone too.
-- Only the character's player and the DM read it.
-- ============================================================================================================
create table if not exists public.character_history (
  id           bigint generated always as identity primary key,
  character_id uuid not null references public.characters(id) on delete cascade,
  kind         text not null check (kind in ('sheet', 'play')),
  data         jsonb not null,
  level        int,
  keep         boolean not null default false,
  note         text check (note is null or length(note) <= 200),
  by_user      uuid default auth.uid() references public.profiles(id) on delete set null,
  at           timestamptz not null default now()
);
create index if not exists character_history_idx on public.character_history(character_id, kind, id desc);
alter table public.character_history enable row level security;
revoke all on public.character_history from anon, authenticated;
grant select on public.character_history to authenticated;
drop policy if exists "owner or DM reads" on public.character_history;
create policy "owner or DM reads" on public.character_history for select to authenticated using (
  public.is_admin() or exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid()));

create or replace function public._history_trim(ch uuid, k text) returns void
language sql security definer set search_path = public as $$
  delete from public.character_history where character_id = ch and kind = k and not keep
    and id <= (select id from public.character_history where character_id = ch and kind = k and not keep order by id desc offset 150 limit 1)
$$;
revoke all on function public._history_trim(uuid, text) from public, anon, authenticated;

create or replace function public._history_sheet() returns trigger
language plpgsql security definer set search_path = public as $$
declare lo int; ln int;
begin
  if old.data is not distinct from new.data then return new; end if;
  lo := case when (old.data->>'level') ~ '^\d+$' then (old.data->>'level')::int end;
  ln := case when (new.data->>'level') ~ '^\d+$' then (new.data->>'level')::int end;
  insert into public.character_history (character_id, kind, data, level, keep, note, by_user)
  values (old.id, 'sheet', old.data, lo, lo is distinct from ln, nullif(current_setting('hb.history_note', true), ''), auth.uid());
  perform public._history_trim(old.id, 'sheet');
  return new;
end $$;
drop trigger if exists characters_history on public.characters;
create trigger characters_history after update of data on public.characters for each row execute function public._history_sheet();

create or replace function public._history_play() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text; ks text[] := '{}';
begin
  if old.data is not distinct from new.data then return new; end if;
  for k in select x from (select jsonb_object_keys(old.data) as x union select jsonb_object_keys(new.data)) s loop
    if (old.data->k) is distinct from (new.data->k) then ks := ks || k; end if;
  end loop;
  -- the sheet setting its own max HP (and the HP that comes with it), or a concentration check being asked or answered,
  -- isn't a change anyone would undo
  if ks <@ array['concCheck'] or (ks <@ array['max', 'hp', 'concCheck'] and (old.data->'max') is distinct from (new.data->'max')) then return new; end if;
  insert into public.character_history (character_id, kind, data, note, by_user)
  values (old.character_id, 'play', old.data, nullif(current_setting('hb.history_note', true), ''), auth.uid());
  perform public._history_trim(old.character_id, 'play');
  return new;
end $$;
drop trigger if exists character_play_history on public.character_play;
create trigger character_play_history after update on public.character_play for each row execute function public._history_play();

-- put a character back as it was before change hid (and everything after it)
create or replace function public.history_restore(hid bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h public.character_history;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into h from public.character_history where id = hid;
  if not found then raise exception 'That point in the history has gone'; end if;
  if not exists (select 1 from public.characters where id = h.character_id and (owner_id = auth.uid() or public.is_admin())) then
    raise exception 'Only the character''s player, or the DM, can do that';
  end if;
  perform set_config('hb.history_note', 'Undo: back to ' || to_char(h.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), true);
  if h.kind = 'sheet' then
    update public.characters set data = h.data,
      name = coalesce(nullif(left(trim(h.data->>'name'), 80), ''), name) where id = h.character_id;
  else
    insert into public.character_play (character_id) values (h.character_id) on conflict do nothing;
    update public.character_play set data = h.data, updated_by = auth.uid(), updated_at = now() where character_id = h.character_id;
  end if;
  perform set_config('hb.history_note', '', true);
  return jsonb_build_object('kind', h.kind, 'character_id', h.character_id, 'at', h.at);
end $$;
revoke all on function public.history_restore(bigint) from public, anon;
grant execute on function public.history_restore(bigint) to authenticated;

-- ============================================================================================================
-- The party's monster journal. The bestiary stays the DM's; the journal is what the party has learned. The DM adds a
-- creature (from the combat tracker or the journal page) and reveals what they like: its name, what it looks like,
-- what it's weak to, resists or shrugs off, anything else. Which bestiary creature an entry is stays in a DM-only
-- table, so nothing about it shows before the DM says. Players add their own notes to entries they can see.
-- ============================================================================================================
create table if not exists public.monster_journal (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name        text check (name is null or length(name) between 1 and 80),
  seen_as     text check (seen_as is null or length(seen_as) <= 300),
  facts       jsonb not null default '[]'::jsonb check (jsonb_typeof(facts) = 'array' and length(facts::text) <= 20000),
  shown       boolean not null default true,
  met         int not null default 1 check (met >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists monster_journal_camp_idx on public.monster_journal(campaign_id);
alter table public.monster_journal enable row level security;
revoke all on public.monster_journal from anon;
drop policy if exists "party reads what's shown" on public.monster_journal;
drop policy if exists "DM writes" on public.monster_journal;
create policy "party reads what's shown" on public.monster_journal for select to authenticated using (public.is_admin() or (shown and public.is_member(campaign_id)));
create policy "DM writes" on public.monster_journal for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop trigger if exists monster_journal_touch on public.monster_journal;
create trigger monster_journal_touch before update on public.monster_journal for each row execute function public.touch_updated_at();

create table if not exists public.monster_journal_refs (
  entry_id    uuid primary key references public.monster_journal(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  ref         text not null check (length(ref) <= 120),
  unique (campaign_id, ref)
);
alter table public.monster_journal_refs enable row level security;
revoke all on public.monster_journal_refs from anon;
drop policy if exists "DM only" on public.monster_journal_refs;
create policy "DM only" on public.monster_journal_refs for all to authenticated using (public.is_admin()) with check (public.is_admin());

create table if not exists public.monster_journal_notes (
  id           uuid primary key default gen_random_uuid(),
  entry_id     uuid not null references public.monster_journal(id) on delete cascade,
  author_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  character_id uuid references public.characters(id) on delete set null,
  char_name    text check (char_name is null or length(char_name) <= 80),
  body         text not null check (length(trim(body)) between 1 and 1000),
  created_at   timestamptz not null default now()
);
create index if not exists monster_journal_notes_idx on public.monster_journal_notes(entry_id);
alter table public.monster_journal_notes enable row level security;
revoke all on public.monster_journal_notes from anon;
revoke update on public.monster_journal_notes from authenticated;
create or replace function public._journal_open(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.monster_journal j where j.id = e and j.shown and public.is_member(j.campaign_id))
$$;
drop policy if exists "party reads" on public.monster_journal_notes;
drop policy if exists "party writes" on public.monster_journal_notes;
drop policy if exists "author or DM removes" on public.monster_journal_notes;
create policy "party reads" on public.monster_journal_notes for select to authenticated using (public._journal_open(entry_id));
create policy "party writes" on public.monster_journal_notes for insert to authenticated with check (author_id = auth.uid() and public._journal_open(entry_id)
  and (character_id is null or exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())));
create policy "author or DM removes" on public.monster_journal_notes for delete to authenticated using (author_id = auth.uid() or public.is_admin());

-- ============================================================================================================
-- Session zero and table safety. Per campaign, the DM writes the tone, what to expect, and the lines (never in the
-- game) and veils (happens off screen) the table agrees; each player ticks that they agree. Players can ask for a line
-- or veil privately (only the DM sees it, and without their name if they like). The X-card: a player taps it at the
-- table and only the DM is told, with no name unless the player adds it.
-- ============================================================================================================
create table if not exists public.campaign_safety (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and length(data::text) <= 30000),
  version     int not null default 1,
  updated_at  timestamptz not null default now()
);
alter table public.campaign_safety enable row level security;
revoke all on public.campaign_safety from anon;
drop policy if exists "party reads" on public.campaign_safety;
drop policy if exists "DM writes" on public.campaign_safety;
create policy "party reads" on public.campaign_safety for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "DM writes" on public.campaign_safety for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- each change the DM makes is a new version, so the page shows who agreed to the latest one
create or replace function public._safety_version() returns trigger
language plpgsql as $$
begin
  if old.data is distinct from new.data then new.version := old.version + 1; new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists campaign_safety_version on public.campaign_safety;
create trigger campaign_safety_version before update on public.campaign_safety for each row execute function public._safety_version();

create table if not exists public.safety_agree (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  version     int not null,
  at          timestamptz not null default now(),
  primary key (campaign_id, user_id)
);
alter table public.safety_agree enable row level security;
revoke all on public.safety_agree from anon;
revoke insert, update, delete on public.safety_agree from authenticated;
drop policy if exists "party reads" on public.safety_agree;
create policy "party reads" on public.safety_agree for select to authenticated using (public.is_admin() or public.is_member(campaign_id));

create table if not exists public.safety_asks (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id     uuid references public.profiles(id) on delete set null,
  kind        text not null check (kind in ('line', 'veil', 'note')),
  body        text not null check (length(trim(body)) between 1 and 500),
  done        boolean not null default false,
  at          timestamptz not null default now()
);
alter table public.safety_asks enable row level security;
revoke all on public.safety_asks from anon;
revoke insert on public.safety_asks from authenticated;
drop policy if exists "DM only" on public.safety_asks;
create policy "DM only" on public.safety_asks for all to authenticated using (public.is_admin()) with check (public.is_admin());

create table if not exists public.x_cards (
  id          bigint generated always as identity primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  who         text check (who is null or length(who) <= 80),
  note        text check (note is null or length(note) <= 200),
  seen        boolean not null default false,
  at          timestamptz not null default now()
);
create index if not exists x_cards_unseen_idx on public.x_cards(seen, at desc);
alter table public.x_cards enable row level security;
revoke all on public.x_cards from anon;
revoke insert on public.x_cards from authenticated;
drop policy if exists "DM only" on public.x_cards;
create policy "DM only" on public.x_cards for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.safety_agree_now(c uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not (public.is_admin() or public.is_member(c)) then raise exception 'That isn''t your campaign'; end if;
  select version into v from public.campaign_safety where campaign_id = c;
  if not found then raise exception 'Your DM hasn''t written the session zero page yet'; end if;
  insert into public.safety_agree (campaign_id, user_id, version, at) values (c, auth.uid(), v, now())
  on conflict (campaign_id, user_id) do update set version = excluded.version, at = now();
  return v;
end $$;

create or replace function public.safety_ask(c uuid, k text, body text, named boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not (public.is_admin() or public.is_member(c)) then raise exception 'That isn''t your campaign'; end if;
  if k not in ('line', 'veil', 'note') then raise exception 'A line, a veil or a note'; end if;
  if length(trim(coalesce(body, ''))) = 0 then raise exception 'Write what you''d like first'; end if;
  if (select count(*) from public.safety_asks where campaign_id = c and at > now() - interval '1 hour') >= 30 then raise exception 'That''s a lot at once: try again later'; end if;
  insert into public.safety_asks (campaign_id, user_id, kind, body) values (c, case when named then auth.uid() end, k, left(trim(body), 500));
end $$;

create or replace function public.x_card(c uuid, named boolean default false, note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not (public.is_admin() or public.is_member(c)) then raise exception 'That isn''t your campaign'; end if;
  if (select count(*) from public.x_cards where campaign_id = c and at > now() - interval '1 minute') >= 6 then return; end if;
  insert into public.x_cards (campaign_id, who, note) values (c,
    case when named then (select display_name from public.profiles where id = auth.uid()) end,
    nullif(left(trim(coalesce(note, '')), 200), ''));
end $$;
revoke all on function public.safety_agree_now(uuid), public.safety_ask(uuid, text, text, boolean), public.x_card(uuid, boolean, text) from public, anon;
grant execute on function public.safety_agree_now(uuid), public.safety_ask(uuid, text, text, boolean), public.x_card(uuid, boolean, text) to authenticated;

-- ============================================================================================================
-- Moment of the night. When a session ends the DM opens a vote from a short list (natural 20s, the biggest hit,
-- creatures downed, Marks given tonight); each player votes for one or writes their own. The DM closes it and the
-- winner goes into the recap, the timeline and, when it names a character, their hero's saga.
-- ============================================================================================================
create table if not exists public.moment_polls (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  status      text not null default 'open' check (status in ('open', 'closed')),
  options     jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and length(options::text) <= 20000),
  winner      jsonb check (winner is null or (jsonb_typeof(winner) = 'object' and length(winner::text) <= 2000)),
  session_id  uuid references public.sessions(id) on delete set null,
  recapped    boolean not null default false,
  opened_at   timestamptz not null default now(),
  closed_at   timestamptz
);
create index if not exists moment_polls_camp_idx on public.moment_polls(campaign_id, opened_at desc);
alter table public.moment_polls enable row level security;
revoke all on public.moment_polls from anon;
drop policy if exists "party reads" on public.moment_polls;
drop policy if exists "DM writes" on public.moment_polls;
create policy "party reads" on public.moment_polls for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "DM writes" on public.moment_polls for all to authenticated using (public.is_admin()) with check (public.is_admin());

create table if not exists public.moment_votes (
  poll_id      uuid not null references public.moment_polls(id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  option_id    text check (option_id is null or length(option_id) <= 40),
  written      text check (written is null or length(written) <= 300),
  character_id uuid references public.characters(id) on delete set null,
  at           timestamptz not null default now(),
  primary key (poll_id, user_id),
  check (option_id is not null or written is not null)
);
alter table public.moment_votes enable row level security;
revoke all on public.moment_votes from anon;
revoke insert, update on public.moment_votes from authenticated;
drop policy if exists "own vote, or the DM" on public.moment_votes;
create policy "own vote, or the DM" on public.moment_votes for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- options: [{ id, text, character_id?, kind? }], up to 12
create or replace function public.moment_open(c uuid, opts jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid; clean jsonb;
begin
  if not public.is_admin() then raise exception 'Only the DM opens the vote'; end if;
  if not exists (select 1 from public.campaigns where id = c) then raise exception 'No such campaign'; end if;
  if exists (select 1 from public.moment_polls where campaign_id = c and status = 'open') then raise exception 'A vote is already open: close it first'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', left(coalesce(nullif(o->>'id', ''), md5(random()::text)), 40), 'text', left(trim(o->>'text'), 300),
    'character_id', case when (o->>'character_id') ~ '^[0-9a-f-]{36}$' then o->>'character_id' end, 'kind', left(coalesce(o->>'kind', ''), 20)) order by n), '[]'::jsonb)
    into clean from jsonb_array_elements(case when jsonb_typeof(opts) = 'array' then opts else '[]'::jsonb end) with ordinality as x(o, n)
    where n <= 12 and length(trim(coalesce(o->>'text', ''))) > 0;
  insert into public.moment_polls (campaign_id, options) values (c, clean) returning id into pid;
  return pid;
end $$;

create or replace function public.moment_vote(p uuid, opt text default null, written text default null, cid uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare m public.moment_polls;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into m from public.moment_polls where id = p;
  if not found then raise exception 'That vote has gone'; end if;
  if not (public.is_admin() or public.is_member(m.campaign_id)) then raise exception 'That isn''t your campaign'; end if;
  if m.status <> 'open' then raise exception 'The vote has closed'; end if;
  written := nullif(left(trim(coalesce(written, '')), 300), '');
  if written is null and not exists (select 1 from jsonb_array_elements(m.options) o where o->>'id' = opt) then raise exception 'Pick a moment, or write one'; end if;
  if cid is not null and not exists (select 1 from public.characters where id = cid and campaign_id = m.campaign_id) then cid := null; end if;
  insert into public.moment_votes (poll_id, user_id, option_id, written, character_id, at)
  values (p, auth.uid(), case when written is null then opt end, written, case when written is not null then cid end, now())
  on conflict (poll_id, user_id) do update set option_id = excluded.option_id, written = excluded.written, character_id = excluded.character_id, at = now();
end $$;

-- close the vote: pick = 'o:<option id>' or 'w:<written text>' to choose (a tie, say); null takes the most votes
-- (on a tie, the first listed, then the first written)
create or replace function public.moment_close(p uuid, pick text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.moment_polls; w jsonb; total int;
begin
  if not public.is_admin() then raise exception 'Only the DM closes the vote'; end if;
  select * into m from public.moment_polls where id = p for update;
  if not found then raise exception 'That vote has gone'; end if;
  select count(*) into total from public.moment_votes where poll_id = p;
  with t as (
    select 'o:' || (o->>'id') as k, o->>'text' as text, nullif(o->>'character_id', '')::uuid as cid, n as ord,
      (select count(*) from public.moment_votes v where v.poll_id = p and v.option_id = o->>'id') as votes
    from jsonb_array_elements(m.options) with ordinality as x(o, n)
    union all
    select 'w:' || lower(written), min(written), (array_agg(character_id order by at) filter (where character_id is not null))[1], 1000 + extract(epoch from min(at)), count(*)
    from public.moment_votes where poll_id = p and written is not null group by lower(written)
  )
  select jsonb_build_object('text', text, 'character_id', cid, 'votes', votes, 'of', total) into w from t
  where pick is null or k = lower(pick) or k = pick
  order by case when pick is null then votes else 0 end desc, ord limit 1;
  update public.moment_polls set status = 'closed', closed_at = now(), winner = w where id = p;
  return w;
end $$;
revoke all on function public.moment_open(uuid, jsonb), public.moment_vote(uuid, text, text, uuid), public.moment_close(uuid, text) from public, anon;
grant execute on function public.moment_open(uuid, jsonb), public.moment_vote(uuid, text, text, uuid), public.moment_close(uuid, text) to authenticated;

-- ============================================================================================================
-- v78 (81 since v81). Which version of this file the database has (db_version). The site compares it with the version it was
-- built for and tells the DM when this file needs running again. Bump the number with every release that changes
-- this file.
-- ============================================================================================================
create or replace function public.db_version() returns int language sql immutable as $$ select 81 $$;
revoke all on function public.db_version() from public;
grant execute on function public.db_version() to anon, authenticated;

-- ============================================================================================================
-- Marks at the table. When the DM awards a Mark to a character in a campaign, a line goes here so the table screen
-- can show it (with its deed) and the session's recap can list it. The party reads its own campaign's; the DM
-- writes them. (The Mark itself stays in character_grants.)
-- ============================================================================================================
create table if not exists public.mark_awards (
  id           bigint generated always as identity primary key,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid references public.characters(id) on delete set null,
  char_name    text not null default '' check (length(char_name) <= 80),
  name         text not null check (length(trim(name)) between 1 and 120),
  deed         text not null default '' check (length(deed) <= 300),
  on_screen    boolean not null default true,
  at           timestamptz not null default now()
);
create index if not exists mark_awards_idx on public.mark_awards(campaign_id, at desc);
alter table public.mark_awards enable row level security;
revoke all on public.mark_awards from anon;
grant select, insert, update, delete on public.mark_awards to authenticated;
drop policy if exists "marks: the party reads" on public.mark_awards;
drop policy if exists "marks: the DM writes" on public.mark_awards;
create policy "marks: the party reads" on public.mark_awards for select to authenticated using (public.is_admin() or public.is_member(campaign_id));
create policy "marks: the DM writes" on public.mark_awards for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ============================================================================================================
-- Handouts on a date. A handout can wait for a day on the campaign calendar (show_day) or for the start of the next
-- session (show_session). It shows by itself when the calendar reaches the day, or when the DM starts a session
-- (the new layout's Start session, or handouts_release from the Session screen).
-- ============================================================================================================
alter table public.handouts add column if not exists show_day int check (show_day is null or show_day between 0 and 100000000);
alter table public.handouts add column if not exists show_session boolean not null default false;
create or replace function public._handouts_on_day() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.handouts set shown = true, shown_at = now(), show_day = null
    where campaign_id = new.campaign_id and not shown and show_day is not null and show_day <= new.day;
  return new;
end $$;
drop trigger if exists campaign_calendar_handouts on public.campaign_calendar;
create trigger campaign_calendar_handouts after insert or update of day on public.campaign_calendar
  for each row execute function public._handouts_on_day();
create or replace function public._handouts_at_session(c uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.handouts set shown = true, shown_at = now(), show_session = false
    where campaign_id = c and not shown and show_session;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public._handouts_on_day(), public._handouts_at_session(uuid) from public, anon, authenticated;
create or replace function public._live_session_handouts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.started_at <> old.started_at then perform public._handouts_at_session(new.campaign_id); end if;
  return new;
end $$;
drop trigger if exists live_session_handouts on public.live_session;
create trigger live_session_handouts after insert or update on public.live_session
  for each row execute function public._live_session_handouts();
-- the Session screen's "Start tonight" (old layout): the DM releases the handouts saved for the next session
create or replace function public.handouts_release(c uuid) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the DM does that'; end if;
  return public._handouts_at_session(c);
end $$;
revoke all on function public.handouts_release(uuid) from public, anon;
grant execute on function public.handouts_release(uuid) to authenticated;

-- ============================================================================================================
-- Your own roll tables (DM only): rumours, weather, encounters by region, tavern events. Each row has a weight and
-- its text; text can roll on another table with [[Table name]] and roll dice with {2d6}.
-- ============================================================================================================
create table if not exists public.roll_tables (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 80),
  folder     text not null default '' check (length(folder) <= 60),
  rows       jsonb not null default '[]'::jsonb check (jsonb_typeof(rows) = 'array' and length(rows::text) <= 60000),
  note       text not null default '' check (length(note) <= 1000),
  updated_at timestamptz not null default now()
);
drop trigger if exists roll_tables_touch on public.roll_tables;
create trigger roll_tables_touch before update on public.roll_tables for each row execute function public.touch_updated_at();
alter table public.roll_tables enable row level security;
revoke all on public.roll_tables from anon;
grant select, insert, update, delete on public.roll_tables to authenticated;
drop policy if exists "roll tables: DM only" on public.roll_tables;
create policy "roll tables: DM only" on public.roll_tables for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ============================================================================================================
-- Letters between sessions. A player writes to someone in the world (an Atlas entry they know, or a name) as one of
-- their characters, dated by the campaign calendar. The DM answers in character when they have time. Only the
-- writer and the DM read a letter.
-- ============================================================================================================
create table if not exists public.letters (
  id           uuid primary key default gen_random_uuid(),
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  author_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  character_id uuid references public.characters(id) on delete set null,
  char_name    text not null default '' check (length(char_name) <= 80),
  to_name      text not null check (length(trim(to_name)) between 1 and 120),
  atlas_id     uuid references public.atlas(id) on delete set null,
  body         text not null check (length(trim(body)) between 1 and 6000),
  sent_day     int check (sent_day is null or sent_day between 0 and 100000000),
  reply        text check (reply is null or length(reply) <= 6000),
  reply_from   text check (reply_from is null or length(reply_from) <= 120),
  reply_day    int check (reply_day is null or reply_day between 0 and 100000000),
  replied_at   timestamptz,
  seen         boolean not null default true,
  created_at   timestamptz not null default now()
);
create index if not exists letters_idx on public.letters(campaign_id, created_at desc);
alter table public.letters enable row level security;
revoke all on public.letters from anon;
grant select, insert, delete on public.letters to authenticated;
grant update (reply, reply_from, reply_day, replied_at, seen) on public.letters to authenticated;
drop policy if exists "letters: writer or DM reads" on public.letters;
drop policy if exists "letters: players write their own" on public.letters;
drop policy if exists "letters: DM answers, writer marks seen" on public.letters;
drop policy if exists "letters: writer or DM deletes" on public.letters;
create policy "letters: writer or DM reads" on public.letters for select to authenticated using (author_id = auth.uid() or public.is_admin());
create policy "letters: players write their own" on public.letters for insert to authenticated with check (
  author_id = auth.uid() and (public.is_admin() or public.is_member(campaign_id)) and reply is null and replied_at is null
  and (character_id is null or exists (select 1 from public.characters c where c.id = character_id and c.owner_id = auth.uid())));
create policy "letters: DM answers, writer marks seen" on public.letters for update to authenticated using (author_id = auth.uid() or public.is_admin());
create policy "letters: writer or DM deletes" on public.letters for delete to authenticated using ((author_id = auth.uid() and reply is null) or public.is_admin());
-- a player can only mark their answer seen; the answer itself is the DM's
create or replace function public._letters_guard() returns trigger language plpgsql as $$
begin
  if not public.is_admin() and (new.reply is distinct from old.reply or new.reply_from is distinct from old.reply_from
    or new.reply_day is distinct from old.reply_day or new.replied_at is distinct from old.replied_at) then
    raise exception 'Only the DM answers letters';
  end if;
  return new;
end $$;
drop trigger if exists letters_guard on public.letters;
create trigger letters_guard before update on public.letters for each row execute function public._letters_guard();

-- ============================================================================================================
-- Rival parties. NPC adventuring parties on the guild board, per campaign. As the calendar moves (rivals_tick, run
-- by a trigger on campaign_calendar), a rival takes a posted contract the party has left past its due day, or one
-- that has sat on the board longer than the rival's patience, if it's within the rival's tier. Rivals also do work
-- off the board (one job at their own colour every `pace` days) and climb the Guild tiers by the Charter's counts:
-- 10 Green for Tier 4, 20 Blue for Tier 3, 15 Red and 1 Black for Tier 2. The party sees the rivals the DM shows.
-- ============================================================================================================
create table if not exists public.rival_parties (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 80),
  members     text not null default '' check (length(members) <= 1000),
  about       text not null default '' check (length(about) <= 2000),
  tier        int not null default 5 check (tier between 1 and 5),
  counts      jsonb not null default '{}'::jsonb check (jsonb_typeof(counts) = 'object' and length(counts::text) <= 400),
  patience    int not null default 10 check (patience between 1 and 365),
  pace        int not null default 7 check (pace between 0 and 365),
  last_day    int,
  shown       boolean not null default true,
  active      boolean not null default true,
  log         jsonb not null default '[]'::jsonb check (jsonb_typeof(log) = 'array' and length(log::text) <= 30000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists rival_parties_idx on public.rival_parties(campaign_id);
drop trigger if exists rival_parties_touch on public.rival_parties;
create trigger rival_parties_touch before update on public.rival_parties for each row execute function public.touch_updated_at();
alter table public.rival_parties enable row level security;
revoke all on public.rival_parties from anon;
grant select, insert, update, delete on public.rival_parties to authenticated;
drop policy if exists "rivals: the party sees the shown ones" on public.rival_parties;
drop policy if exists "rivals: DM keeps them" on public.rival_parties;
create policy "rivals: the party sees the shown ones" on public.rival_parties for select to authenticated using (public.is_admin() or (shown and public.is_member(campaign_id)));
create policy "rivals: DM keeps them" on public.rival_parties for all to authenticated using (public.is_admin()) with check (public.is_admin());

alter table public.contracts add column if not exists rival_id uuid references public.rival_parties(id) on delete set null;
alter table public.contracts add column if not exists posted_day int check (posted_day is null or posted_day between 0 and 100000000);
alter table public.contracts drop constraint if exists contracts_status_check;
alter table public.contracts add constraint contracts_status_check check (status in ('draft', 'open', 'taken', 'done', 'failed', 'withdrawn', 'rival'));
-- the board day a contract went up, for the rivals' patience
create or replace function public._contracts_posted_day() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'open' and (tg_op = 'INSERT' or old.status is distinct from 'open') and new.posted_day is null then
    select day into new.posted_day from public.campaign_calendar where campaign_id = new.campaign_id;
  end if;
  return new;
end $$;
drop trigger if exists contracts_posted_day on public.contracts;
create trigger contracts_posted_day before insert or update of status on public.contracts for each row execute function public._contracts_posted_day();

-- the tier a rival reaches with these counts (the Charter's promotion counts; Tier 1 is never counted towards)
create or replace function public._rival_tier(t int, k jsonb) returns int language plpgsql immutable as $$
declare g int := coalesce((k->>'5')::int, 0); b int := coalesce((k->>'4')::int, 0); r int := coalesce((k->>'3')::int, 0); x int := coalesce((k->>'2')::int, 0);
begin
  if t = 5 and g >= 10 then t := 4; end if;
  if t = 4 and b >= 20 then t := 3; end if;
  if t = 3 and r >= 15 and x >= 1 then t := 2; end if;
  return t;
end $$;

create or replace function public._rivals_tick(c uuid, today int) returns int
language plpgsql security definer set search_path = public as $$
declare rv public.rival_parties; k public.contracts; n int := 0; jobs int; ct int; t2 int; kk jsonb;
begin
  if today is null then return 0; end if;
  -- off the board: one job at the rival's own colour every `pace` days
  for rv in select * from public.rival_parties where campaign_id = c and active order by created_at loop
    if rv.last_day is null then update public.rival_parties set last_day = today where id = rv.id; continue; end if;
    if rv.pace > 0 and today > rv.last_day then
      jobs := (today - rv.last_day) / rv.pace;
      if jobs > 0 then
        kk := jsonb_set(rv.counts, array[rv.tier::text], to_jsonb(coalesce((rv.counts->>rv.tier::text)::int, 0) + least(jobs, 50)));
        t2 := public._rival_tier(rv.tier, kk);
        update public.rival_parties set counts = kk, tier = t2, last_day = rv.last_day + jobs * rv.pace,
          log = (case when t2 <> rv.tier then log || jsonb_build_array(jsonb_build_object('day', today, 'text', 'Promoted to Tier ' || t2)) else log end)
          where id = rv.id;
      end if;
    end if;
  end loop;
  -- on the board: contracts left too long go to a rival that may take them (the lowest-ranked one first)
  for k in select * from public.contracts where campaign_id = c and status = 'open'
      and ((due_day is not null and due_day < today) or (posted_day is not null and today - posted_day >= 1)) order by created_at loop
    select * into rv from public.rival_parties r where r.campaign_id = c and r.active
      and (k.tier is null or k.tier >= r.tier)
      and ((k.due_day is not null and k.due_day < today) or (k.posted_day is not null and today - k.posted_day >= r.patience))
      order by r.tier desc, random() limit 1;
    if not found then continue; end if;
    update public.contracts set status = 'rival', rival_id = rv.id, closed_at = now() where id = k.id;
    ct := coalesce(k.tier, rv.tier);
    if ct between 1 and 5 then
      kk := jsonb_set(rv.counts, array[ct::text], to_jsonb(coalesce((rv.counts->>ct::text)::int, 0) + 1));
    else kk := rv.counts; end if;
    t2 := public._rival_tier(rv.tier, kk);
    update public.rival_parties set counts = kk, tier = t2,
      log = log || jsonb_build_array(jsonb_build_object('day', today, 'text', 'Took ' || k.title)) ||
        (case when t2 <> rv.tier then jsonb_build_array(jsonb_build_object('day', today, 'text', 'Promoted to Tier ' || t2)) else '[]'::jsonb end)
      where id = rv.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._rivals_tick(uuid, int), public._rival_tier(int, jsonb), public._contracts_posted_day() from public, anon, authenticated;
create or replace function public._calendar_rivals() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._rivals_tick(new.campaign_id, new.day);
  return new;
end $$;
drop trigger if exists campaign_calendar_rivals on public.campaign_calendar;
create trigger campaign_calendar_rivals after insert or update of day on public.campaign_calendar
  for each row execute function public._calendar_rivals();
-- the DM can run it by hand (after adding a rival, say)
create or replace function public.rivals_tick(c uuid) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the DM does that'; end if;
  return public._rivals_tick(c, (select day from public.campaign_calendar where campaign_id = c));
end $$;
revoke all on function public.rivals_tick(uuid) from public, anon;
grant execute on function public.rivals_tick(uuid) to authenticated;

-- ============================================================================================================
-- The one-shot shelf (DM only). Each pack is a ready-to-run one-shot: its story for the DM, the people and places,
-- quests, handouts and pregens. Packs live here, not in the site's files, so the lore in them stays private.
-- Run it makes a campaign (or uses one) with the pack's quests and handouts hidden and its pregens as the DM's own
-- characters, ready to hand to players; oneshot_runs remembers what each run made so it can be cleared.
-- ============================================================================================================
create table if not exists public.oneshot_packs (
  id         uuid primary key default gen_random_uuid(),
  key        text unique check (key is null or key ~ '^[a-z0-9-]{1,60}$'),
  name       text not null check (length(trim(name)) between 1 and 120),
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and length(data::text) <= 400000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists oneshot_packs_touch on public.oneshot_packs;
create trigger oneshot_packs_touch before update on public.oneshot_packs for each row execute function public.touch_updated_at();
create table if not exists public.oneshot_runs (
  id          uuid primary key default gen_random_uuid(),
  pack_id     uuid references public.oneshot_packs(id) on delete set null,
  pack_name   text not null default '' check (length(pack_name) <= 120),
  campaign_id uuid references public.campaigns(id) on delete set null,
  made        jsonb not null default '{}'::jsonb check (jsonb_typeof(made) = 'object' and length(made::text) <= 20000),
  new_camp    boolean not null default false,
  at          timestamptz not null default now()
);
alter table public.oneshot_packs enable row level security;
alter table public.oneshot_runs enable row level security;
revoke all on public.oneshot_packs, public.oneshot_runs from anon;
grant select, insert, update, delete on public.oneshot_packs, public.oneshot_runs to authenticated;
drop policy if exists "one-shots: DM only" on public.oneshot_packs;
drop policy if exists "one-shot runs: DM only" on public.oneshot_runs;
create policy "one-shots: DM only" on public.oneshot_packs for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "one-shot runs: DM only" on public.oneshot_runs for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ============================================================================================================
-- v79. Faction clocks: progress clocks for factions, threats and projects. A clock has a number of segments; the DM
-- fills them by hand, or sets it to tick by itself every so many days as the campaign calendar moves. Each change is
-- logged, and `seen` keeps how full it was when the DM last looked, so the site can say what moved. Only the DM reads
-- the table (what happens when a clock fills is a secret); players see the clocks the DM shows through clocks_shown.
-- ============================================================================================================
create table if not exists public.faction_clocks (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 120),
  kind        text not null default 'faction' check (kind in ('faction', 'threat', 'project')),
  faction_id  uuid references public.atlas(id) on delete set null,
  segments    int not null default 6 check (segments between 2 and 24),
  filled      int not null default 0,
  every_days  int not null default 0 check (every_days between 0 and 3650),
  step        int not null default 1 check (step between 1 and 12),
  last_day    int,
  seen        int not null default 0,
  full_day    int,
  when_full   text not null default '' check (length(when_full) <= 2000),
  note        text not null default '' check (length(note) <= 2000),
  shown       boolean not null default false,
  active      boolean not null default true,
  log         jsonb not null default '[]'::jsonb check (jsonb_typeof(log) = 'array' and length(log::text) <= 20000),
  sort        int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (filled between 0 and segments)
);
create index if not exists faction_clocks_idx on public.faction_clocks(campaign_id, sort);
alter table public.faction_clocks enable row level security;
revoke all on public.faction_clocks from anon;
grant select, insert, update, delete on public.faction_clocks to authenticated;
drop policy if exists "clocks: DM only" on public.faction_clocks;
create policy "clocks: DM only" on public.faction_clocks for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- the calendar moved: clocks that tick by themselves fill one step for every `every_days` that passed
create or replace function public._clocks_tick(c uuid, today int) returns int
language plpgsql security definer set search_path = public as $$
declare k public.faction_clocks; n int; nf int; moved int := 0;
begin
  if today is null then return 0; end if;
  for k in select * from public.faction_clocks where campaign_id = c and active and every_days > 0 loop
    if k.last_day is null or today < k.last_day then
      update public.faction_clocks set last_day = today where id = k.id; continue;
    end if;
    n := (today - k.last_day) / k.every_days;
    if n <= 0 then continue; end if;
    if k.filled >= k.segments then update public.faction_clocks set last_day = k.last_day + n * k.every_days where id = k.id; continue; end if;
    nf := least(k.segments, k.filled + n * k.step);
    update public.faction_clocks set filled = nf, last_day = k.last_day + n * k.every_days,
      full_day = case when nf >= k.segments and k.full_day is null then today else full_day end,
      log = (select coalesce(jsonb_agg(e order by o), '[]'::jsonb) from (
               select e, o from jsonb_array_elements(k.log || jsonb_build_array(jsonb_build_object('day', today, 'at', now(), 'from', k.filled, 'to', nf, 'why', 'Time passed')))
               with ordinality as t(e, o) order by o desc limit 40) z),
      updated_at = now()
    where id = k.id;
    moved := moved + 1;
  end loop;
  return moved;
end $$;
revoke all on function public._clocks_tick(uuid, int) from public, anon, authenticated;
create or replace function public._calendar_clocks() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._clocks_tick(new.campaign_id, new.day);
  return new;
end $$;
revoke all on function public._calendar_clocks() from public, anon, authenticated;
drop trigger if exists campaign_calendar_clocks on public.campaign_calendar;
create trigger campaign_calendar_clocks after insert or update of day on public.campaign_calendar
  for each row execute function public._calendar_clocks();

-- what the players may see: shown clocks, without the DM's notes or what happens when they fill
create or replace function public.clocks_shown(c uuid) returns table (id uuid, name text, kind text, faction text, segments int, filled int)
language sql stable security definer set search_path = public as $$
  select k.id, k.name, k.kind, a.name, k.segments, k.filled
  from public.faction_clocks k left join public.atlas a on a.id = k.faction_id and a.revealed
  where k.campaign_id = c and k.shown and (public.is_admin() or public.is_member(c))
  order by k.sort, k.created_at
$$;
revoke all on function public.clocks_shown(uuid) from public, anon;
grant execute on function public.clocks_shown(uuid) to authenticated;

-- ============================================================================================================
-- v79. Player tracker (DM only): the DM's own list of hooks for each character in a campaign (threads to pull for
-- that player), with a note. The rest of the tracker (unspent rewards, last spotlight) is worked out from the
-- characters, rolls, Marks and handouts the DM can already read.
-- ============================================================================================================
create table if not exists public.player_hooks (
  character_id uuid primary key references public.characters(id) on delete cascade,
  campaign_id  uuid references public.campaigns(id) on delete cascade,
  hooks        jsonb not null default '[]'::jsonb check (jsonb_typeof(hooks) = 'array' and length(hooks::text) <= 20000),
  note         text not null default '' check (length(note) <= 4000),
  updated_at   timestamptz not null default now()
);
alter table public.player_hooks enable row level security;
revoke all on public.player_hooks from anon;
grant select, insert, update, delete on public.player_hooks to authenticated;
drop policy if exists "player hooks: DM only" on public.player_hooks;
create policy "player hooks: DM only" on public.player_hooks for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ============================================================================================================
-- v81. The rumour board: rumours for each town, true, false or partly true, ticked off when the party hears them.
-- The table is the DM's alone; players read the ones they've heard through rumours_heard, which never says whether
-- a rumour is true and never shows the DM's note.
-- ============================================================================================================
create table if not exists public.rumours (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  town        text not null check (length(trim(town)) between 1 and 80),
  text        text not null check (length(trim(text)) between 1 and 500),
  truth       text not null default 'unknown' check (truth in ('true', 'false', 'partly', 'unknown')),
  source      text check (source is null or length(source) <= 120),
  note        text check (note is null or length(note) <= 2000),
  heard       boolean not null default false,
  heard_day   int check (heard_day is null or heard_day between 0 and 100000000),
  heard_at    timestamptz,
  heard_by    text check (heard_by is null or length(heard_by) <= 200),
  created_at  timestamptz not null default now()
);
create index if not exists rumours_camp_idx on public.rumours(campaign_id, town);
alter table public.rumours enable row level security;
revoke all on public.rumours from anon;
grant select, insert, update, delete on public.rumours to authenticated;
drop policy if exists "rumours: DM only" on public.rumours;
create policy "rumours: DM only" on public.rumours for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.rumours_heard(c uuid) returns table (id uuid, town text, text text, source text, heard_day int, heard_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, r.town, r.text, r.source, r.heard_day, r.heard_at
  from public.rumours r
  where r.campaign_id = c and r.heard and (public.is_admin() or public.is_member(c))
  order by r.town, r.heard_at nulls last, r.created_at
$$;
revoke all on function public.rumours_heard(uuid) from public, anon;
grant execute on function public.rumours_heard(uuid) to authenticated;

-- v81. Calendar events get a kind (festival, deadline, holy day, meeting) and can repeat every year or every month.
alter table public.calendar_events add column if not exists kind text not null default 'event';
alter table public.calendar_events add column if not exists repeat text not null default '';
alter table public.calendar_events drop constraint if exists calendar_events_kind_check;
alter table public.calendar_events add constraint calendar_events_kind_check check (kind in ('event', 'festival', 'deadline', 'holy', 'meeting'));
alter table public.calendar_events drop constraint if exists calendar_events_repeat_check;
alter table public.calendar_events add constraint calendar_events_repeat_check check (repeat in ('', 'year', 'month'));

-- v81. Shops restock between sessions: a line the DM stocked by hand fills back up to the number it was given (full_qty).
-- Lines already on the shelves start full at what they hold now.
alter table public.shop_stock add column if not exists full_qty int check (full_qty is null or full_qty >= 0);
update public.shop_stock set full_qty = qty where full_qty is null and qty is not null and not gen;
