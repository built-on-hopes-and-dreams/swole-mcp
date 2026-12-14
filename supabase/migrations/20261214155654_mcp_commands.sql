-- MCP-first commands (docs/decisions/0026-mcp-first-commands.md).
--
-- Agents (MCP clients) sign in through Supabase Auth's OAuth 2.1 server. Their access tokens carry
-- a `client_id` claim. Such a token may read the user's rows while the agent is connected, but
-- never write them directly:
-- every agent write goes through the API, which checks the agent's permissions (agent_access) and
-- commits with `command_commit` using the server key. The phone (a first-party session, no
-- `client_id`) keeps writing through sync_push as before.

-- ── who may write directly ───────────────────────────────────────────────────

-- True for the app's own sessions; false for a token issued to an OAuth client (an agent).
create function public.is_first_party()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'client_id', '') = ''
$$;
grant execute on function public.is_first_party() to anon, authenticated, service_role;

-- Restrictive policies AND with the existing "add own" / "change own" ones.
create policy "workouts: agents write only through the API" on public.workouts
  as restrictive for insert to authenticated with check ((select public.is_first_party()));
create policy "workouts: agents change only through the API" on public.workouts
  as restrictive for update to authenticated using ((select public.is_first_party())) with check ((select public.is_first_party()));
create policy "exercises: agents write only through the API" on public.exercises
  as restrictive for insert to authenticated with check ((select public.is_first_party()));
create policy "exercises: agents change only through the API" on public.exercises
  as restrictive for update to authenticated using ((select public.is_first_party())) with check ((select public.is_first_party()));
create policy "exercise_prefs: agents write only through the API" on public.exercise_prefs
  as restrictive for insert to authenticated with check ((select public.is_first_party()));
create policy "exercise_prefs: agents change only through the API" on public.exercise_prefs
  as restrictive for update to authenticated using ((select public.is_first_party())) with check ((select public.is_first_party()));
create policy "workout_templates: agents write only through the API" on public.workout_templates
  as restrictive for insert to authenticated with check ((select public.is_first_party()));
create policy "workout_templates: agents change only through the API" on public.workout_templates
  as restrictive for update to authenticated using ((select public.is_first_party())) with check ((select public.is_first_party()));
create policy "workout_routines: agents write only through the API" on public.workout_routines
  as restrictive for insert to authenticated with check ((select public.is_first_party()));
create policy "workout_routines: agents change only through the API" on public.workout_routines
  as restrictive for update to authenticated using ((select public.is_first_party())) with check ((select public.is_first_party()));

-- ── what each agent may do ───────────────────────────────────────────────────

-- Permissions per (user, agent). Supabase's OAuth server has no custom scopes, so the consent page
-- stores what the user picked here. Written only by the API (server key) after it has checked
-- the request came from the user's own session; the user's own session reads them.
create table public.agent_access (
  user_id      uuid not null references auth.users (id) on delete cascade,
  client_id    text not null,
  client_name  text not null default '',
  scopes       text[] not null default '{read}',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  last_used_at timestamptz,
  primary key (user_id, client_id),
  constraint agent_access_scopes check (
    scopes <@ array['read', 'write:workouts', 'write:templates', 'write:routines', 'write:exercises']::text[]
    and 'read' = any (scopes)
  )
);

alter table public.agent_access enable row level security;
create policy "agent_access: read own" on public.agent_access
  for select to authenticated using (user_id = (select auth.uid()) and (select public.is_first_party()));
grant select on table public.agent_access to authenticated;
grant select, insert, update, delete on table public.agent_access to service_role;

-- True for the app's own sessions, and for an agent the user still has connected. An agent that
-- was disconnected keeps its access token until it expires; from the disconnect on it reads
-- nothing (its permissions row is gone). Security definer: agents can't read agent_access.
create function public.may_read_own_data()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_first_party()
      or exists (select 1 from public.agent_access a
                 where a.user_id = (select auth.uid()) and a.client_id = (select auth.jwt()) ->> 'client_id')
$$;
revoke execute on function public.may_read_own_data() from public;
grant execute on function public.may_read_own_data() to anon, authenticated, service_role;

-- Restrictive: ANDs with each table's own "read own" policy.
create policy "workouts: disconnected agents read nothing" on public.workouts
  as restrictive for select to authenticated using ((select public.may_read_own_data()));
create policy "exercises: disconnected agents read nothing" on public.exercises
  as restrictive for select to authenticated using ((select public.may_read_own_data()));
create policy "exercise_prefs: disconnected agents read nothing" on public.exercise_prefs
  as restrictive for select to authenticated using ((select public.may_read_own_data()));
create policy "workout_templates: disconnected agents read nothing" on public.workout_templates
  as restrictive for select to authenticated using ((select public.may_read_own_data()));
create policy "workout_routines: disconnected agents read nothing" on public.workout_routines
  as restrictive for select to authenticated using ((select public.may_read_own_data()));

-- ── what agents did ──────────────────────────────────────────────────────────

-- One row per committed write command: who, which command, the input it was given, every document
-- before and after (for undo), and the output it returned (so a retried idempotency key gets the
-- same answer without writing again).
create table public.agent_changes (
  id              uuid primary key,
  user_id         uuid not null references auth.users (id) on delete cascade,
  client_id       text,
  client_name     text not null default '',
  command         text not null,
  input           jsonb not null,
  output          jsonb not null,
  -- [{ entity, id, before, beforeDeleted, beforeVersion, after, afterDeleted, afterVersion }]
  changes         jsonb not null,
  idempotency_key text,
  undoes          uuid references public.agent_changes (id),
  -- To the millisecond, as the log pages by it (list_changes cursors carry it exactly).
  created_at      timestamptz not null default date_trunc('milliseconds', now()),
  undone_at       timestamptz,
  constraint agent_changes_changes check (jsonb_typeof(changes) = 'array')
);
-- A key is the caller's own: two agents (or an agent and the app) may pick the same one.
create unique index agent_changes_idempotency on public.agent_changes (user_id, (coalesce(client_id, '')), idempotency_key) where idempotency_key is not null;
create index agent_changes_user_created on public.agent_changes (user_id, created_at desc, id desc);
create index agent_changes_user_client on public.agent_changes (user_id, client_id, created_at desc, id desc);

alter table public.agent_changes enable row level security;
create policy "agent_changes: read own" on public.agent_changes
  for select to authenticated using (user_id = (select auth.uid()) and (select public.is_first_party()));
grant select on table public.agent_changes to authenticated;
grant select, insert, update, delete on table public.agent_changes to service_role;

-- ── reading documents for a command ──────────────────────────────────────────

-- A document's version: its updated_at, to the millisecond, as an ISO string.
create function public.doc_version(t timestamptz)
returns text
language sql
immutable
set search_path = ''
as $$
  select to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- The user's own documents of the given kinds (all ids, or only p_ids), with their versions.
-- Deleted ones only when asked. Server key only: the API calls it after checking permissions.
create function public.command_load(p_user uuid, p_entities text[], p_ids text[] default null, p_with_deleted boolean default false)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('entity', d.entity, 'id', d.id, 'doc', d.doc, 'version', public.doc_version(d.updated_at), 'deleted', d.deleted)), '[]'::jsonb)
  from (
    select 'workout' as entity, w.id::text as id, w.doc, w.updated_at, w.deleted_at is not null as deleted
      from public.workouts w where w.user_id = p_user
    union all
    select 'exercise', e.id, e.doc, e.updated_at, e.deleted_at is not null
      from public.exercises e where e.owner_id = p_user
    union all
    select 'exercise_pref', p.exercise_id, p.doc, p.updated_at, p.deleted_at is not null
      from public.exercise_prefs p where p.user_id = p_user
    union all
    select 'template', t.id::text, t.doc, t.updated_at, t.deleted_at is not null
      from public.workout_templates t where t.user_id = p_user
    union all
    select 'routine', r.id::text, r.doc, r.updated_at, r.deleted_at is not null
      from public.workout_routines r where r.user_id = p_user
  ) d
  where d.entity = any (p_entities)
    and (p_ids is null or d.id = any (p_ids))
    and (p_with_deleted or not d.deleted);
$$;

revoke execute on function public.command_load(uuid, text[], text[], boolean) from public, anon, authenticated;
grant execute on function public.command_load(uuid, text[], text[], boolean) to service_role;

-- Agents read a user's log by start time (history, medals); keep that a range scan for years of data.
create index workouts_user_started on public.workouts (user_id, started_at desc, id desc) where deleted_at is null;
-- Finds the workouts that hold an exercise (`doc -> 'exercises' @> [{exerciseId}]`) without reading
-- every workout: records and history read this on each write, over years of workouts.
create index workouts_exercises on public.workouts using gin ((doc -> 'exercises') jsonb_path_ops) where deleted_at is null;

-- The user's live workouts, newest first (same start: higher id first, so the lower id is the
-- earlier one, as on the phone). before is strict, after is inclusive; p_limit null = all.
-- Server key only.
create function public.command_workouts(
  p_user uuid,
  p_before timestamptz default null,
  p_after timestamptz default null,
  p_exercise text default null,
  p_routine text default null,
  p_finished_only boolean default false,
  p_limit integer default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  out jsonb;
begin
  -- Built per call (EXECUTE), so each filter is only in the query when it is given: a generic
  -- plan for "p_exercise is null or …" can't use the exercises index (workouts_exercises).
  execute format(
    $q$
    select coalesce(jsonb_agg(jsonb_build_object('entity', 'workout', 'id', x.id, 'doc', x.doc, 'version', public.doc_version(x.updated_at), 'deleted', false)
                              order by x.started_at desc, x.id desc), '[]'::jsonb)
    from (
      select w.id::text as id, w.doc, w.updated_at, w.started_at
      from public.workouts w
      where w.user_id = $1
        and w.deleted_at is null
        %s %s %s %s %s
      order by w.started_at desc, w.id desc
      limit $7
    ) x
    $q$,
    case when p_before is not null then 'and w.started_at < $2' end,
    case when p_after is not null then 'and w.started_at >= $3' end,
    case when p_exercise is not null then $c$and w.doc -> 'exercises' @> jsonb_build_array(jsonb_build_object('exerciseId', $4::text))$c$ end,
    case when p_routine is not null then $c$and w.doc -> 'scheduled' ->> 'routineId' = $5$c$ end,
    case when p_finished_only then $c$and w.doc ->> 'endedAt' is not null$c$ end
  )
  into out
  using p_user, p_before, p_after, p_exercise, p_routine, p_finished_only, p_limit;
  return out;
end;
$$;

revoke execute on function public.command_workouts(uuid, timestamptz, timestamptz, text, text, boolean, integer) from public, anon, authenticated;
grant execute on function public.command_workouts(uuid, timestamptz, timestamptz, text, text, boolean, integer) to service_role;

-- ── committing a command ─────────────────────────────────────────────────────

-- Commits one command's writes in one transaction, or none of them.
--
-- p := {
--   changeId, user, clientId, clientName, command, input, output, idempotencyKey, now, undo,
--   changes: [{ entity, id, op: 'put' | 'delete', expect: null | version, doc }]
-- }
-- - expect null: the record must not exist at all (a new id). Else it must exist at that version
--   (deleted or not): someone else's change in between fails the whole command as stale.
-- - put stores doc (its updatedAt is the new version); delete keeps the document and marks it
--   deleted at now (old workouts still show a deleted template's name).
-- - Every written row is read back and compared with what was sent; any difference rolls it all back.
-- - A repeated idempotency key (per user and caller) returns the first call's output and writes
--   nothing. Calls with the same key wait for each other, so two at once can't both write.
-- - A new record (expect null) is inserted only if no row has its id, even one written a moment
--   ago by the phone's sync: then the command is stale.
-- - Returns what is stored now for every record it wrote (`stored`), so the API can check its
--   answer against the database's own copy.
-- - undo: the change this one reverts; it is marked undone, once.
-- - The audit row's times are the server's (the log reads in the order things happened); the
--   documents' stamp is p.now, which the API moves past any newer stored version.
--
-- Errors are raised with message 'command:<code>' and a JSON detail: invalid, stale, conflict, integrity.
create function public.command_commit(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (p ->> 'user')::uuid;
  stamp timestamptz := (p ->> 'now')::timestamptz;
  idem text := nullif(p ->> 'idempotencyKey', '');
  undo_id uuid := nullif(p ->> 'undo', '')::uuid;
  prior public.agent_changes;
  c jsonb;
  ent text;
  rid text;
  expect text;
  op text;
  cur_doc jsonb;
  cur_at timestamptz;
  cur_deleted boolean;
  found_row boolean;
  after_doc jsonb;
  after_at timestamptz;
  after_deleted boolean;
  audit jsonb := '[]'::jsonb;
begin
  if uid is null or stamp is null then
    raise exception using message = 'command:invalid', detail = '{"reason":"no user or time"}';
  end if;

  if idem is not null then
    -- Same key at the same time: the second waits here, then sees the first one's row.
    perform pg_advisory_xact_lock(hashtextextended(uid::text || '/' || coalesce(p ->> 'clientId', '') || '/' || idem, 0));
    select * into prior from public.agent_changes
      where user_id = uid and coalesce(client_id, '') = coalesce(p ->> 'clientId', '') and idempotency_key = idem;
    if found then
      if prior.command <> (p ->> 'command') or prior.input <> (p -> 'input') then
        raise exception using message = 'command:conflict',
          detail = jsonb_build_object('reason', 'this idempotency key was already used for a different call', 'changeId', prior.id)::text;
      end if;
      return jsonb_build_object('replayed', true, 'output', prior.output);
    end if;
  end if;

  if undo_id is not null then
    update public.agent_changes set undone_at = now()
      where id = undo_id and user_id = uid and undone_at is null;
    if not found then
      raise exception using message = 'command:conflict', detail = jsonb_build_object('reason', 'change not found or already undone', 'changeId', undo_id)::text;
    end if;
  end if;

  for c in select * from jsonb_array_elements(p -> 'changes') loop
    ent := c ->> 'entity';
    rid := c ->> 'id';
    op := c ->> 'op';
    expect := c ->> 'expect';
    cur_doc := null; cur_at := null; cur_deleted := null; found_row := false;

    -- Lock and read the current row.
    case ent
      when 'workout' then
        select w.doc, w.updated_at, w.deleted_at is not null, true into cur_doc, cur_at, cur_deleted, found_row
          from public.workouts w where w.user_id = uid and w.id = rid::uuid for update;
      when 'exercise' then
        if exists (select 1 from public.exercises e where e.id = rid and e.owner_id is distinct from uid) then
          raise exception using message = 'command:conflict', detail = jsonb_build_object('reason', 'not your exercise', 'entity', ent, 'id', rid)::text;
        end if;
        select e.doc, e.updated_at, e.deleted_at is not null, true into cur_doc, cur_at, cur_deleted, found_row
          from public.exercises e where e.id = rid and e.owner_id = uid for update;
      when 'exercise_pref' then
        select x.doc, x.updated_at, x.deleted_at is not null, true into cur_doc, cur_at, cur_deleted, found_row
          from public.exercise_prefs x where x.user_id = uid and x.exercise_id = rid for update;
      when 'template' then
        select t.doc, t.updated_at, t.deleted_at is not null, true into cur_doc, cur_at, cur_deleted, found_row
          from public.workout_templates t where t.user_id = uid and t.id = rid::uuid for update;
      when 'routine' then
        select r.doc, r.updated_at, r.deleted_at is not null, true into cur_doc, cur_at, cur_deleted, found_row
          from public.workout_routines r where r.user_id = uid and r.id = rid::uuid for update;
      else
        raise exception using message = 'command:invalid', detail = jsonb_build_object('reason', 'unknown entity', 'entity', ent)::text;
    end case;
    found_row := coalesce(found_row, false);

    if expect is null and found_row then
      raise exception using message = 'command:stale',
        detail = jsonb_build_object('entity', ent, 'id', rid, 'version', public.doc_version(cur_at), 'reason', 'already exists')::text;
    elsif expect is not null and (not found_row or public.doc_version(cur_at) <> expect) then
      raise exception using message = 'command:stale',
        detail = jsonb_build_object('entity', ent, 'id', rid, 'version', case when found_row then public.doc_version(cur_at) end)::text;
    end if;

    if op = 'put' then
      if jsonb_typeof(c -> 'doc') is distinct from 'object'
         or (c -> 'doc' ->> case when ent = 'exercise_pref' then 'exerciseId' else 'id' end) is distinct from rid then
        raise exception using message = 'command:invalid', detail = jsonb_build_object('reason', 'document id does not match', 'entity', ent, 'id', rid)::text;
      end if;
      after_at := (c -> 'doc' ->> 'updatedAt')::timestamptz;
      if found_row then
        -- It exists at the expected version and is locked: change it.
        case ent
          when 'workout' then
            update public.workouts set doc = c -> 'doc', started_at = (c -> 'doc' ->> 'startedAt')::timestamptz, updated_at = after_at, deleted_at = null
              where user_id = uid and id = rid::uuid;
          when 'exercise' then
            update public.exercises set doc = c -> 'doc', forked_from_id = c -> 'doc' ->> 'forkedFromId', updated_at = after_at, deleted_at = null
              where owner_id = uid and id = rid;
          when 'exercise_pref' then
            update public.exercise_prefs set doc = c -> 'doc', updated_at = after_at, deleted_at = null where user_id = uid and exercise_id = rid;
          when 'template' then
            update public.workout_templates set doc = c -> 'doc', updated_at = after_at, deleted_at = null where user_id = uid and id = rid::uuid;
          when 'routine' then
            update public.workout_routines set doc = c -> 'doc', updated_at = after_at, deleted_at = null where user_id = uid and id = rid::uuid;
        end case;
      else
        -- New: insert only if no row took the id meanwhile (nothing was there to lock).
        case ent
          when 'workout' then
            insert into public.workouts (user_id, id, doc, started_at, updated_at, deleted_at)
            values (uid, rid::uuid, c -> 'doc', (c -> 'doc' ->> 'startedAt')::timestamptz, after_at, null)
            on conflict do nothing;
          when 'exercise' then
            insert into public.exercises (id, owner_id, doc, forked_from_id, updated_at, deleted_at)
            values (rid, uid, c -> 'doc', c -> 'doc' ->> 'forkedFromId', after_at, null)
            on conflict do nothing;
          when 'exercise_pref' then
            insert into public.exercise_prefs (user_id, exercise_id, doc, updated_at, deleted_at)
            values (uid, rid, c -> 'doc', after_at, null)
            on conflict do nothing;
          when 'template' then
            insert into public.workout_templates (user_id, id, doc, updated_at, deleted_at)
            values (uid, rid::uuid, c -> 'doc', after_at, null)
            on conflict do nothing;
          when 'routine' then
            insert into public.workout_routines (user_id, id, doc, updated_at, deleted_at)
            values (uid, rid::uuid, c -> 'doc', after_at, null)
            on conflict do nothing;
        end case;
        if not found then
          raise exception using message = 'command:stale',
            detail = jsonb_build_object('entity', ent, 'id', rid, 'reason', 'already exists')::text;
        end if;
      end if;
    elsif op = 'delete' then
      if not found_row then
        raise exception using message = 'command:invalid', detail = jsonb_build_object('reason', 'nothing to delete', 'entity', ent, 'id', rid)::text;
      end if;
      case ent
        when 'workout' then update public.workouts set deleted_at = stamp, updated_at = stamp where user_id = uid and id = rid::uuid;
        when 'exercise' then update public.exercises set deleted_at = stamp, updated_at = stamp where owner_id = uid and id = rid;
        when 'exercise_pref' then update public.exercise_prefs set deleted_at = stamp, updated_at = stamp where user_id = uid and exercise_id = rid;
        when 'template' then update public.workout_templates set deleted_at = stamp, updated_at = stamp where user_id = uid and id = rid::uuid;
        when 'routine' then update public.workout_routines set deleted_at = stamp, updated_at = stamp where user_id = uid and id = rid::uuid;
      end case;
    else
      raise exception using message = 'command:invalid', detail = jsonb_build_object('reason', 'unknown op', 'op', op)::text;
    end if;

    -- Read back what is stored now and compare it with what was sent.
    after_doc := null; after_at := null; after_deleted := null;
    case ent
      when 'workout' then select w.doc, w.updated_at, w.deleted_at is not null into after_doc, after_at, after_deleted from public.workouts w where w.user_id = uid and w.id = rid::uuid;
      when 'exercise' then select e.doc, e.updated_at, e.deleted_at is not null into after_doc, after_at, after_deleted from public.exercises e where e.owner_id = uid and e.id = rid;
      when 'exercise_pref' then select x.doc, x.updated_at, x.deleted_at is not null into after_doc, after_at, after_deleted from public.exercise_prefs x where x.user_id = uid and x.exercise_id = rid;
      when 'template' then select t.doc, t.updated_at, t.deleted_at is not null into after_doc, after_at, after_deleted from public.workout_templates t where t.user_id = uid and t.id = rid::uuid;
      when 'routine' then select r.doc, r.updated_at, r.deleted_at is not null into after_doc, after_at, after_deleted from public.workout_routines r where r.user_id = uid and r.id = rid::uuid;
    end case;
    if after_doc is null
       or (op = 'put' and (after_doc <> (c -> 'doc') or after_deleted or public.doc_version(after_at) <> public.doc_version((c -> 'doc' ->> 'updatedAt')::timestamptz)))
       or (op = 'delete' and (not after_deleted or after_at <> stamp)) then
      raise exception using message = 'command:integrity', detail = jsonb_build_object('entity', ent, 'id', rid, 'reason', 'the stored document differs from the one sent')::text;
    end if;

    audit := audit || jsonb_build_object(
      'entity', ent, 'id', rid,
      'before', cur_doc,
      'beforeDeleted', cur_deleted,
      'beforeVersion', case when found_row then public.doc_version(cur_at) end,
      'after', after_doc, 'afterDeleted', after_deleted, 'afterVersion', public.doc_version(after_at)
    );
  end loop;

  insert into public.agent_changes (id, user_id, client_id, client_name, command, input, output, changes, idempotency_key, undoes)
  values ((p ->> 'changeId')::uuid, uid, nullif(p ->> 'clientId', ''), coalesce(p ->> 'clientName', ''), p ->> 'command',
          p -> 'input', p -> 'output', audit, idem, undo_id);

  return jsonb_build_object(
    'replayed', false,
    'output', p -> 'output',
    'stored', (select coalesce(jsonb_agg(jsonb_build_object('entity', a ->> 'entity', 'id', a ->> 'id', 'doc', a -> 'after', 'deleted', (a ->> 'afterDeleted')::boolean, 'version', a ->> 'afterVersion')), '[]'::jsonb)
               from jsonb_array_elements(audit) a)
  );
end;
$$;

revoke execute on function public.command_commit(jsonb) from public, anon, authenticated;
grant execute on function public.command_commit(jsonb) to service_role;
