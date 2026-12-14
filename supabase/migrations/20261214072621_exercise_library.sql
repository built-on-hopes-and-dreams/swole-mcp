-- Exercise library and sync (docs/decisions/0021-exercise-library.md, ADR 0008).
--
-- exercises: the shared catalogue AND each user's own exercises, one document shape (`doc`,
--   validated by the API against @swole/shared exerciseSchema). Catalogue rows: owner_id null,
--   id `cat-…`, written only by the generated seed (supabase/seeds), versioned by `rev`.
--   Own rows: owner_id = the user, id a UUID made on the device, synced through the outbox.
--   Rows are never deleted (history references them): `deleted_at` hides them.
-- workouts, exercise_prefs: the user's own documents, synced through the outbox.
--
-- Every synced row has `updated_at` (the device's last-write-wins stamp) and `changed_at` (the
-- server's own clock, set by trigger: the pull cursor).

-- ── exercises ────────────────────────────────────────────────────────────────
create table public.exercises (
  id          text primary key,
  owner_id    uuid references auth.users (id) on delete cascade,
  doc         jsonb not null,
  -- Catalogue version that last changed this row (catalogue rows only): the catalogue pull cursor.
  rev         integer,
  forked_from_id text,
  updated_at  timestamptz not null default now(),
  changed_at  timestamptz not null default clock_timestamp(),
  deleted_at  timestamptz,
  constraint exercises_namespace check (
    (owner_id is null and id ~ '^cat-[a-z0-9-]+$' and rev is not null)
    or (owner_id is not null and rev is null
        and id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  ),
  constraint exercises_doc_shape check (jsonb_typeof(doc) = 'object' and doc ->> 'id' = id)
);

-- Forking a friend's template twice reuses the first copy of their exercise.
create unique index exercises_owner_fork on public.exercises (owner_id, forked_from_id)
  where owner_id is not null and forked_from_id is not null;
create index exercises_owner_changed on public.exercises (owner_id, changed_at) where owner_id is not null;
create index exercises_catalog_rev on public.exercises (rev) where owner_id is null;

alter table public.exercises enable row level security;

create policy "exercises: read catalogue and own" on public.exercises
  for select to authenticated using (owner_id is null or owner_id = (select auth.uid()));
create policy "exercises: add own" on public.exercises
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "exercises: change own" on public.exercises
  for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

grant select, insert, update on table public.exercises to authenticated;
grant select, insert, update, delete on table public.exercises to service_role;

-- ── workouts ─────────────────────────────────────────────────────────────────
create table public.workouts (
  user_id    uuid not null references auth.users (id) on delete cascade,
  id         uuid not null,
  doc        jsonb not null,
  started_at timestamptz not null,
  updated_at timestamptz not null,
  changed_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (user_id, id),
  constraint workouts_doc_shape check (jsonb_typeof(doc) = 'object' and doc ->> 'id' = id::text)
);
create index workouts_user_changed on public.workouts (user_id, changed_at);

alter table public.workouts enable row level security;

create policy "workouts: read own" on public.workouts
  for select to authenticated using (user_id = (select auth.uid()));
create policy "workouts: add own" on public.workouts
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "workouts: change own" on public.workouts
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update on table public.workouts to authenticated;
grant select, insert, update, delete on table public.workouts to service_role;

-- ── exercise_prefs ───────────────────────────────────────────────────────────
-- "My settings for this exercise" (favourite, note). Any exercise id: catalogue or own.
create table public.exercise_prefs (
  user_id     uuid not null references auth.users (id) on delete cascade,
  exercise_id text not null,
  doc         jsonb not null,
  updated_at  timestamptz not null,
  changed_at  timestamptz not null default clock_timestamp(),
  deleted_at  timestamptz,
  primary key (user_id, exercise_id),
  constraint exercise_prefs_doc_shape check (jsonb_typeof(doc) = 'object' and doc ->> 'exerciseId' = exercise_id)
);
create index exercise_prefs_user_changed on public.exercise_prefs (user_id, changed_at);

alter table public.exercise_prefs enable row level security;

create policy "exercise_prefs: read own" on public.exercise_prefs
  for select to authenticated using (user_id = (select auth.uid()));
create policy "exercise_prefs: add own" on public.exercise_prefs
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "exercise_prefs: change own" on public.exercise_prefs
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update on table public.exercise_prefs to authenticated;
grant select, insert, update, delete on table public.exercise_prefs to service_role;

-- ── server change stamp ──────────────────────────────────────────────────────
-- clock_timestamp(), not now(): close to commit time, so the pull horizon (sync_pull) covers it.
create function public.stamp_changed_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.changed_at := clock_timestamp();
  return new;
end;
$$;

create trigger exercises_changed before insert or update on public.exercises
  for each row execute procedure public.stamp_changed_at();
create trigger workouts_changed before insert or update on public.workouts
  for each row execute procedure public.stamp_changed_at();
create trigger exercise_prefs_changed before insert or update on public.exercise_prefs
  for each row execute procedure public.stamp_changed_at();

-- ── push ─────────────────────────────────────────────────────────────────────
-- Applies a batch of outbox changes as the calling user (security invoker: RLS applies).
-- Documents arrive already validated by the API. Last write wins on updated_at; an older change
-- is acked but changes nothing. Each change succeeds or fails alone.
-- Input: [{seq, entity, id, op, doc, updatedAt}]. Output: [{seq, status, error?}].
create function public.sync_push(changes jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  c jsonb;
  stamp timestamptz;
  results jsonb := '[]'::jsonb;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = 'insufficient_privilege';
  end if;
  for c in select * from jsonb_array_elements(changes) loop
    begin
      stamp := (c ->> 'updatedAt')::timestamptz;
      case c ->> 'entity'
        when 'workout' then
          if c ->> 'op' = 'upsert' then
            insert into public.workouts as w (user_id, id, doc, started_at, updated_at, deleted_at)
            values (uid, (c ->> 'id')::uuid, c -> 'doc', (c -> 'doc' ->> 'startedAt')::timestamptz, stamp, null)
            on conflict (user_id, id) do update
              set doc = excluded.doc, started_at = excluded.started_at, updated_at = excluded.updated_at, deleted_at = null
              where w.updated_at <= excluded.updated_at;
          else
            update public.workouts set deleted_at = stamp, updated_at = stamp
              where user_id = uid and id = (c ->> 'id')::uuid and updated_at <= stamp;
          end if;
        when 'exercise' then
          if c ->> 'op' = 'upsert' then
            insert into public.exercises as e (id, owner_id, doc, forked_from_id, updated_at, deleted_at)
            values (c ->> 'id', uid, c -> 'doc', c -> 'doc' ->> 'forkedFromId', stamp, null)
            on conflict (id) do update
              set doc = excluded.doc, forked_from_id = excluded.forked_from_id, updated_at = excluded.updated_at, deleted_at = null
              where e.owner_id = uid and e.updated_at <= excluded.updated_at;
          elsif jsonb_typeof(c -> 'doc') = 'object' then
            -- The document stays: old workouts still show its name and muscles. With the last
            -- document attached, a record the server never saw (made and deleted offline) is kept
            -- as a tombstone too.
            insert into public.exercises as e (id, owner_id, doc, forked_from_id, updated_at, deleted_at)
            values (c ->> 'id', uid, c -> 'doc', c -> 'doc' ->> 'forkedFromId', stamp, stamp)
            on conflict (id) do update
              set deleted_at = excluded.deleted_at, updated_at = excluded.updated_at
              where e.owner_id = uid and e.updated_at <= excluded.updated_at;
          else
            update public.exercises set deleted_at = stamp, updated_at = stamp
              where owner_id = uid and id = c ->> 'id' and updated_at <= stamp;
          end if;
        when 'exercise_pref' then
          if c ->> 'op' = 'upsert' then
            insert into public.exercise_prefs as p (user_id, exercise_id, doc, updated_at, deleted_at)
            values (uid, c ->> 'id', c -> 'doc', stamp, null)
            on conflict (user_id, exercise_id) do update
              set doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = null
              where p.updated_at <= excluded.updated_at;
          else
            update public.exercise_prefs set deleted_at = stamp, updated_at = stamp
              where user_id = uid and exercise_id = c ->> 'id' and updated_at <= stamp;
          end if;
        else
          raise exception 'unknown entity %', c ->> 'entity';
      end case;
      results := results || jsonb_build_object('seq', c -> 'seq', 'status', 'ok');
    exception when others then
      results := results || jsonb_build_object('seq', c -> 'seq', 'status', 'rejected', 'error', sqlerrm);
    end;
  end loop;
  return results;
end;
$$;

revoke execute on function public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated, service_role;

-- ── pull ─────────────────────────────────────────────────────────────────────
-- The caller's own records changed after the cursor (changed_at, key), oldest first. Rows
-- stamped in the last 30 seconds wait for the next pull: a transaction that started earlier
-- may still commit a row with an older stamp, and the cursor must never pass it.
create function public.sync_pull(after_at timestamptz, after_key text, max_rows integer)
returns table (entity text, id text, doc jsonb, updated_at timestamptz, deleted boolean, changed_at timestamptz, key text)
language sql
stable -- one cutoff for the whole statement (statement_timestamp), never per row
security invoker
set search_path = ''
as $$
  with mine as (
    select 'workout' as entity, w.id::text as id, w.doc, w.updated_at, w.deleted_at is not null as deleted, w.changed_at
      from public.workouts w where w.user_id = (select auth.uid())
    union all
    select 'exercise', e.id, e.doc, e.updated_at, e.deleted_at is not null, e.changed_at
      from public.exercises e where e.owner_id = (select auth.uid())
    union all
    select 'exercise_pref', p.exercise_id, p.doc, p.updated_at, p.deleted_at is not null, p.changed_at
      from public.exercise_prefs p where p.user_id = (select auth.uid())
  )
  select m.entity, m.id, m.doc, m.updated_at, m.deleted, m.changed_at, m.entity || ':' || m.id as key
  from mine m
  where m.changed_at < statement_timestamp() - interval '30 seconds'
    and (after_at is null or (m.changed_at, m.entity || ':' || m.id) > (after_at, after_key))
  order by m.changed_at, key
  limit least(greatest(max_rows, 1), 500);
$$;

revoke execute on function public.sync_pull(timestamptz, text, integer) from public, anon;
grant execute on function public.sync_pull(timestamptz, text, integer) to authenticated, service_role;

-- Catalogue rows changed after catalogue version `since`, and the newest version. The app ships
-- a snapshot of one version, so it only ever asks for what changed after it.
create function public.catalog_pull(since integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'version', coalesce((select max(rev) from public.exercises where owner_id is null), 0),
    'exercises', coalesce((
      select jsonb_agg(jsonb_build_object('doc', e.doc, 'deleted', e.deleted_at is not null) order by e.id)
      from public.exercises e
      where e.owner_id is null and e.rev > since
    ), '[]'::jsonb)
  );
$$;

revoke execute on function public.catalog_pull(integer) from public, anon;
grant execute on function public.catalog_pull(integer) to authenticated, service_role;
