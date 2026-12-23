-- Instant sync (ADR 0030): a per-user change order with no settle horizon, and a live signal
-- that tells the user's open phones to pull the moment their data changes on the server
-- (an agent's MCP write, another phone, anything).
--
-- 1. Order. Every write to a user's synced rows takes the next number of that user's counter
--    (public.sync_state). The counter row stays locked until the transaction ends, so a user's
--    numbers become visible in the order they were taken: a reader who sees number N has already
--    seen every number below it. The pull cursor is (sync_seq, key); the old 30 second horizon,
--    which guarded the timestamp cursor against late commits, is gone. All rows a transaction
--    writes for one user share its number.
-- 2. Signal. The first write of a transaction for a user sends one Realtime Broadcast on the
--    private topic `user:<id>` (event `sync`, payload {seq}). Broadcasts from the database go out
--    only once the transaction commits. A failed send never fails the write: phones still pull on
--    foreground and on every reconnect.
-- 3. Access. A signed-in user may receive only their own topic (policy on realtime.messages).

-- ── per-user counter ─────────────────────────────────────────────────────────
create table public.sync_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  seq     bigint not null default 0
);
-- Only the stamp trigger and sync_lock (security definer) write it. A user may read their own
-- number (explicit grants, ADR 0012); nothing else.
alter table public.sync_state enable row level security;
revoke all on table public.sync_state from public, anon, authenticated;
grant select on table public.sync_state to authenticated;
grant select, insert, update, delete on table public.sync_state to service_role;
create policy "sync_state: read own" on public.sync_state
  for select to authenticated using (user_id = (select auth.uid()));

-- ── live signal (any feature may send one) ───────────────────────────────────
-- Sends `event` with `payload` to the user's private topic. Never raises: a signal is a hint.
create function public.live_signal(uid uuid, event text, payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(payload, event, 'user:' || uid::text, true);
exception when others then
  raise warning 'live_signal % for %: %', event, uid, sqlerrm;
end;
$$;
revoke execute on function public.live_signal(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.live_signal(uuid, text, jsonb) to service_role;

-- The transaction's number for this user: taken (and signalled) on the first call, then reused.
-- The number is kept in a transaction-local setting, so a rolled-back savepoint (sync_push applies
-- each change alone) forgets it together with the counter bump and the signal.
create function public.sync_next_seq(uid uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  k   text := 'swole.sync_seq_' || replace(uid::text, '-', '');
  cur text := current_setting(k, true);
  s   bigint;
begin
  if cur is not null and cur <> '' then
    return cur::bigint;
  end if;
  insert into public.sync_state as st (user_id, seq) values (uid, 1)
    on conflict (user_id) do update set seq = st.seq + 1
    returning st.seq into s;
  perform set_config(k, s::text, true);
  perform public.live_signal(uid, 'sync', jsonb_build_object('seq', s));
  return s;
end;
$$;
revoke execute on function public.sync_next_seq(uuid) from public, anon, authenticated;
grant execute on function public.sync_next_seq(uuid) to service_role;

-- ── stamp: the user's change number and who wrote it ─────────────────────────
-- tg_argv[0] names the owner column; a row with no owner (a catalogue exercise) gets no number.
-- sync_by is the agent that wrote this version (the name agent_changes records), from the
-- transaction-local swole.sync_by that command_commit sets for an agent's call; null when the
-- user's own app wrote it. The app shows "<agent> edited" from it.
create function public.sync_stamp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid;
begin
  -- Read the named column directly (no to_jsonb of the whole row and its document on every write).
  if tg_argv[0] = 'owner_id' then owner := new.owner_id; else owner := new.user_id; end if;
  if owner is not null then
    new.sync_seq := public.sync_next_seq(owner);
    new.sync_by := nullif(current_setting('swole.sync_by', true), '');
  end if;
  return new;
end;
$$;

alter table public.workouts          add column sync_seq bigint not null default 0;
alter table public.workouts          add column sync_by text;
alter table public.exercises         add column sync_seq bigint not null default 0;
alter table public.exercises         add column sync_by text;
alter table public.exercise_prefs    add column sync_seq bigint not null default 0;
alter table public.exercise_prefs    add column sync_by text;
alter table public.workout_templates add column sync_seq bigint not null default 0;
alter table public.workout_templates add column sync_by text;
alter table public.workout_routines  add column sync_seq bigint not null default 0;
alter table public.workout_routines  add column sync_by text;
alter table public.shares            add column sync_seq bigint not null default 0;
alter table public.shares            add column sync_by text;

create index workouts_user_seq          on public.workouts (user_id, sync_seq);
create index exercises_owner_seq        on public.exercises (owner_id, sync_seq) where owner_id is not null;
create index exercise_prefs_user_seq    on public.exercise_prefs (user_id, sync_seq);
create index workout_templates_user_seq on public.workout_templates (user_id, sync_seq);
create index workout_routines_user_seq  on public.workout_routines (user_id, sync_seq);
create index shares_user_seq            on public.shares (user_id, sync_seq);

drop trigger workouts_changed on public.workouts;
drop trigger exercises_changed on public.exercises;
drop trigger exercise_prefs_changed on public.exercise_prefs;
drop trigger workout_templates_changed on public.workout_templates;
drop trigger workout_routines_changed on public.workout_routines;
drop trigger shares_changed on public.shares;
drop function public.stamp_changed_at();

create trigger workouts_sync_stamp before insert or update on public.workouts
  for each row execute function public.sync_stamp('user_id');
create trigger exercises_sync_stamp before insert or update on public.exercises
  for each row execute function public.sync_stamp('owner_id');
create trigger exercise_prefs_sync_stamp before insert or update on public.exercise_prefs
  for each row execute function public.sync_stamp('user_id');
create trigger workout_templates_sync_stamp before insert or update on public.workout_templates
  for each row execute function public.sync_stamp('user_id');
create trigger workout_routines_sync_stamp before insert or update on public.workout_routines
  for each row execute function public.sync_stamp('user_id');
create trigger shares_sync_stamp before insert or update on public.shares
  for each row execute function public.sync_stamp('user_id');

-- ── pull: by change number, no horizon ──────────────────────────────────────
-- Rows written before this migration keep number 0: a pull from the start (no cursor) has them.
-- The API refuses an old timestamp cursor, and the new app deletes its own before its first pull.
-- The time-based pull and its change stamp go: the change number replaces them. The API still
-- running calls the old pull until the new API is live, so deploy the database and the API
-- together (docs/ci-cd.md).
drop function public.sync_pull(timestamptz, text, integer);
alter table public.workouts          drop column changed_at;
alter table public.exercises         drop column changed_at;
alter table public.exercise_prefs    drop column changed_at;
alter table public.workout_templates drop column changed_at;
alter table public.workout_routines  drop column changed_at;
alter table public.shares            drop column changed_at;
create function public.sync_pull(after_seq bigint, after_key text, max_rows integer)
returns table (entity text, id text, doc jsonb, updated_at timestamptz, deleted boolean, seq bigint, key text, by text)
language sql
stable
security invoker
set search_path = ''
as $$
  -- Each branch filters on its (user, sync_seq) index; the exact (seq, key) cut is below.
  with mine as (
    select 'workout' as entity, w.id::text as id, w.doc, w.updated_at, w.deleted_at is not null as deleted, w.sync_seq as seq, w.sync_by as by
      from public.workouts w where w.user_id = (select auth.uid()) and w.sync_seq >= coalesce(after_seq, 0)
    union all
    select 'exercise', e.id, e.doc, e.updated_at, e.deleted_at is not null, e.sync_seq, e.sync_by
      from public.exercises e where e.owner_id = (select auth.uid()) and e.sync_seq >= coalesce(after_seq, 0)
    union all
    select 'exercise_pref', p.exercise_id, p.doc, p.updated_at, p.deleted_at is not null, p.sync_seq, p.sync_by
      from public.exercise_prefs p where p.user_id = (select auth.uid()) and p.sync_seq >= coalesce(after_seq, 0)
    union all
    select 'template', t.id::text, t.doc, t.updated_at, t.deleted_at is not null, t.sync_seq, t.sync_by
      from public.workout_templates t where t.user_id = (select auth.uid()) and t.sync_seq >= coalesce(after_seq, 0)
    union all
    select 'routine', r.id::text, r.doc, r.updated_at, r.deleted_at is not null, r.sync_seq, r.sync_by
      from public.workout_routines r where r.user_id = (select auth.uid()) and r.sync_seq >= coalesce(after_seq, 0)
    union all
    select 'share', s.id::text, s.doc, s.updated_at, s.deleted_at is not null, s.sync_seq, s.sync_by
      from public.shares s where s.user_id = (select auth.uid()) and s.sync_seq >= coalesce(after_seq, 0)
  )
  select m.entity, m.id, m.doc, m.updated_at, m.deleted, m.seq, m.entity || ':' || m.id as key, m.by
  from mine m
  where after_seq is null or (m.seq, m.entity || ':' || m.id) > (after_seq, coalesce(after_key, ''))
  order by m.seq, key
  limit least(greatest(max_rows, 1), 500);
$$;
revoke execute on function public.sync_pull(bigint, text, integer) from public, anon;
grant execute on function public.sync_pull(bigint, text, integer) to authenticated, service_role;

-- ── who may hear a topic ─────────────────────────────────────────────────────
-- No ALTER TABLE on realtime.messages: Supabase owns it and already has RLS on. Only the user's
-- own app (not an agent's token) joins: the signal is for phones.
create policy "live: own user topic only" on realtime.messages
  for select to authenticated
  using (
    (select realtime.topic()) = 'user:' || (select auth.uid())::text
    and realtime.messages.extension in ('broadcast')
    and (select public.is_first_party())
  );

-- ── lock order ───────────────────────────────────────────────────────────────
-- The change number is taken under the user's sync_state row lock, held to commit. A writer that
-- locks a document row first (command_commit's FOR UPDATE, sync_push's first upsert) and then
-- the counter can deadlock with one that holds the counter and wants that document. Both entry
-- points take the counter lock first: writes for one user then run one after another.
create function public.sync_lock(uid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if uid is null then return; end if;
  if uid is distinct from (select auth.uid()) and coalesce((select auth.jwt()) ->> 'role', '') <> 'service_role' then
    raise exception 'not your sync state' using errcode = 'insufficient_privilege';
  end if;
  insert into public.sync_state (user_id) values (uid) on conflict (user_id) do nothing;
  perform 1 from public.sync_state where user_id = uid for update;
end;
$$;
revoke execute on function public.sync_lock(uuid) from public, anon;
grant execute on function public.sync_lock(uuid) to authenticated, service_role;

alter function public.sync_push(jsonb) rename to sync_push_rows;
create function public.sync_push(changes jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform public.sync_lock((select auth.uid()));
  return public.sync_push_rows(changes);
end;
$$;
revoke execute on function public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated, service_role;

alter function public.command_commit(jsonb) rename to command_commit_rows;
create function public.command_commit(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform public.sync_lock(nullif(p ->> 'user', '')::uuid);
  -- An agent's call (a client id) names the versions it writes; the app's own calls don't. The
  -- API gives every agent a name (an agent registered without one is UNNAMED_AGENT, shared), the
  -- same one its change log stores.
  if nullif(p ->> 'clientId', '') is not null then
    if nullif(p ->> 'clientName', '') is null then
      raise exception 'command_commit: an agent call needs clientName';
    end if;
    perform set_config('swole.sync_by', p ->> 'clientName', true);
  end if;
  return public.command_commit_rows(p);
end;
$$;
revoke execute on function public.command_commit(jsonb) from public, anon, authenticated;
grant execute on function public.command_commit(jsonb) to service_role;
