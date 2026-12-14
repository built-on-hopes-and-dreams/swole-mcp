-- Workout routines (docs/decisions/0025-routines-and-notifications.md), synced like templates
-- (ADR 0008, 0023). The document is validated by the API against @swole/shared routineSchema.
-- Rows are never deleted: workouts done for a routine still name it, so a delete only sets
-- `deleted_at` and keeps the last document.

create table public.workout_routines (
  user_id    uuid not null references auth.users (id) on delete cascade,
  id         uuid not null,
  doc        jsonb not null,
  updated_at timestamptz not null,
  changed_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (user_id, id),
  constraint workout_routines_doc_shape check (jsonb_typeof(doc) = 'object' and doc ->> 'id' = id::text)
);
create index workout_routines_user_changed on public.workout_routines (user_id, changed_at);

alter table public.workout_routines enable row level security;

create policy "workout_routines: read own" on public.workout_routines
  for select to authenticated using (user_id = (select auth.uid()));
create policy "workout_routines: add own" on public.workout_routines
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "workout_routines: change own" on public.workout_routines
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update on table public.workout_routines to authenticated;
grant select, insert, update, delete on table public.workout_routines to service_role;

create trigger workout_routines_changed before insert or update on public.workout_routines
  for each row execute procedure public.stamp_changed_at();

-- ── sync: the same two functions, with routines added ────────────────────────
create or replace function public.sync_push(changes jsonb)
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
        when 'template' then
          if c ->> 'op' = 'upsert' then
            insert into public.workout_templates as t (user_id, id, doc, updated_at, deleted_at)
            values (uid, (c ->> 'id')::uuid, c -> 'doc', stamp, null)
            on conflict (user_id, id) do update
              set doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = null
              where t.updated_at <= excluded.updated_at;
          elsif jsonb_typeof(c -> 'doc') = 'object' then
            -- The document stays: workouts done from it still show its name. With the last
            -- document attached, a template made and deleted offline is kept as a tombstone too.
            insert into public.workout_templates as t (user_id, id, doc, updated_at, deleted_at)
            values (uid, (c ->> 'id')::uuid, c -> 'doc', stamp, stamp)
            on conflict (user_id, id) do update
              set deleted_at = excluded.deleted_at, updated_at = excluded.updated_at
              where t.updated_at <= excluded.updated_at;
          else
            update public.workout_templates set deleted_at = stamp, updated_at = stamp
              where user_id = uid and id = (c ->> 'id')::uuid and updated_at <= stamp;
          end if;
        when 'routine' then
          if c ->> 'op' = 'upsert' then
            insert into public.workout_routines as r (user_id, id, doc, updated_at, deleted_at)
            values (uid, (c ->> 'id')::uuid, c -> 'doc', stamp, null)
            on conflict (user_id, id) do update
              set doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = null
              where r.updated_at <= excluded.updated_at;
          elsif jsonb_typeof(c -> 'doc') = 'object' then
            -- Workouts done for it still name it, so the document stays (a tombstone).
            insert into public.workout_routines as r (user_id, id, doc, updated_at, deleted_at)
            values (uid, (c ->> 'id')::uuid, c -> 'doc', stamp, stamp)
            on conflict (user_id, id) do update
              set deleted_at = excluded.deleted_at, updated_at = excluded.updated_at
              where r.updated_at <= excluded.updated_at;
          else
            update public.workout_routines set deleted_at = stamp, updated_at = stamp
              where user_id = uid and id = (c ->> 'id')::uuid and updated_at <= stamp;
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

create or replace function public.sync_pull(after_at timestamptz, after_key text, max_rows integer)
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
    union all
    select 'template', t.id::text, t.doc, t.updated_at, t.deleted_at is not null, t.changed_at
      from public.workout_templates t where t.user_id = (select auth.uid())
    union all
    select 'routine', r.id::text, r.doc, r.updated_at, r.deleted_at is not null, r.changed_at
      from public.workout_routines r where r.user_id = (select auth.uid())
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
