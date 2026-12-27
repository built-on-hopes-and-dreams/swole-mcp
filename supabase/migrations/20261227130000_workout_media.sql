-- Photos and videos of a workout (ADR 0088): of a set, an exercise or the whole workout. The row is
-- written when one is added; its files go to the private bucket workout-media afterwards.

create table app.workout_media (                               -- root; agents never write it, and never open a file
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  workout_id uuid not null, workout_exercise_id uuid, set_id uuid,
  kind text not null check (kind in ('photo','video')),
  width integer not null check (width between 1 and 20000), height integer not null check (height between 1 and 20000),
  duration_ms integer check (duration_ms between 1 and 61000),
  audience text not null check (audience in ('workout','only_me')),   -- workout: whoever sees the workout or a post of it
  created_at timestamptz not null,
  uploaded_at timestamptz,                                    -- null = still only on the phone that took it
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  check ((kind = 'video') = (duration_ms is not null)),
  foreign key (owner_id, workout_id) references app.workouts on delete cascade,
  -- A removed exercise leaves its photos with the workout, a removed set with its exercise.
  foreign key (owner_id, workout_exercise_id, workout_id) references app.workout_exercises (owner_id, id, workout_id) on delete set null (workout_exercise_id),
  foreign key (owner_id, set_id) references app.workout_sets (owner_id, id) on delete set null (set_id));
create index workout_media_workout on app.workout_media (owner_id, workout_id, created_at);
create index workout_media_instance on app.workout_media (owner_id, workout_exercise_id) where workout_exercise_id is not null;
create index workout_media_set on app.workout_media (owner_id, set_id) where set_id is not null;

-- BEGIN GENERATED registry (npm run db:registry from packages/shared/src/db/registry.ts)
insert into sync.tables (name, rank, root, root_fk, root_key, root_key_type, key_cols, read_class, write_scope, delete_mode, holds_catalogue) values
  ('workout_media', 76, null, null, null, null, array['owner_id','id'], 'training', null, 'hard', false);
select sync.register(name) from sync.tables where name in ('workout_media') order by rank;
-- END GENERATED registry

-- ── files ─────────────────────────────────────────────────────────────────────
-- A row that goes with its workout can come back for as long as its change is kept (sync.keep_change_set:
-- 90 days, 2 years for an agent's), so its files wait that long and a week more; coming back keeps them.
-- One deleted by itself has its files removed at once (delete_workout_media).
create function app.workout_media_files() returns trigger language plpgsql security definer set search_path = '' as $$
declare names text[]; m app.workout_media := coalesce(new, old);
begin
  names := array[m.owner_id || '/' || m.id || case m.kind when 'photo' then '.jpg' else '.mp4' end, m.owner_id || '/' || m.id || '-thumb.jpg'];
  if tg_op = 'INSERT' then
    delete from private.jobs j where j.owner_id = m.owner_id and j.kind = 'delete_storage' and j.done_at is null
      and j.payload ->> 'bucket' = 'workout-media' and j.payload ->> 'path' = any (names);
  elsif coalesce(current_setting('swole.purging', true), '') <> 'on' then
    insert into private.jobs (owner_id, kind, payload, run_after)
    select m.owner_id, 'delete_storage', jsonb_build_object('bucket', 'workout-media', 'path', n),
      now() + interval '7 days' + case sync.actor_kind() when 'app' then interval '90 days' else interval '2 years' end from unnest(names) n;
  end if;
  return null;
end $$;
revoke execute on function app.workout_media_files() from public;
create trigger workout_media_files after insert or delete on app.workout_media for each row execute function app.workout_media_files();

-- Deleting the account removes the whole folder, as for the other two buckets.
create or replace function app.delete_account() returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := sync.uid(); t text; o uuid; cs uuid;
begin
  if uid is null or sync.actor_kind() <> 'app' then raise exception 'delete_account needs the user''s own app' using errcode = 'insufficient_privilege'; end if;
  -- Every counter it writes under (the account's own and each tagger's), locked at once in owner order:
  -- two deletions that tag each other then wait in turn instead of each holding one lock and wanting the other's.
  perform 1 from sync.state
  where owner_id = uid or owner_id in (select c.owner_id from app.workout_companions c where c.companion_id = uid)
  order by owner_id for update;
  -- Other people's synced rows that name this account (their workout tags) go first, each owner's in a
  -- change set of its own, logged as usual, so their phones pull the removal. (Not in the build spec, whose
  -- purge-flagged cascade deleted them unlogged and left those phones holding the tag.)
  for o in select distinct c.owner_id from app.workout_companions c where c.companion_id = uid order by 1 loop
    cs := gen_random_uuid();
    perform set_config('swole.uid', o::text, true);
    perform set_config('swole.actor_kind', 'system', true);
    perform set_config('swole.actor_id', 'delete_account', true);
    perform set_config('swole.actor_name', 'Swole', true);
    perform set_config('swole.scopes', '', true);
    perform set_config('swole.client_id', '', true);
    perform set_config('swole.change_set', cs::text, true);
    insert into sync.change_sets (owner_id, id, status, actor_kind, actor_id, actor_name, command, input, read_class, issued_at)
    values (o, cs, 'committed', 'system', 'delete_account', 'Swole', 'remove_deleted_companion', '{}', 'training', now());
    delete from app.workout_companions where owner_id = o and companion_id = uid;
  end loop;
  perform set_config('swole.uid', uid::text, true);
  perform set_config('swole.actor_kind', 'app', true);
  perform set_config('swole.change_set', '', true);
  perform set_config('swole.purging', 'on', true);
  insert into private.jobs (owner_id, kind, payload) values
    (uid, 'delete_storage', jsonb_build_object('bucket', 'avatars', 'prefix', uid::text || '/')),
    (uid, 'delete_storage', jsonb_build_object('bucket', 'body-photos', 'prefix', uid::text || '/')),
    (uid, 'delete_storage', jsonb_build_object('bucket', 'workout-media', 'prefix', uid::text || '/'));
  -- Owned rows first, children before parents (registry rank, descending): one cascade from accounts
  -- checks a no-action reference (a workout's exercise) before the other cascade path has removed the
  -- row that holds it, and fails. (Not in the build spec, whose single delete failed on a workout of an own exercise.)
  for t in select name from sync.tables order by rank desc loop
    execute format('delete from app.%I where owner_id = $1', t) using uid;
  end loop;
  delete from app.accounts where id = uid;                    -- cascades the social, grant and sync rows
end $$;

-- ── who may see one ───────────────────────────────────────────────────────────
-- The owner; and, once it is uploaded and not kept to themselves, whoever may see the finished workout
-- or a live post that covers it. Read on every request, so making something private works at once.
create function app.can_view_workout_media(viewer uuid, owner uuid, media uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app.workout_media m join app.workouts w on w.owner_id = m.owner_id and w.id = m.workout_id
    where m.owner_id = owner and m.id = media
      and (viewer = owner
           or (m.audience = 'workout' and m.uploaded_at is not null and w.ended_at is not null
               and (app.can_view(viewer, owner, 'workouts', w.audience)
                    or exists (select 1 from app.shares s
                               where s.owner_id = owner and s.workout_id = m.workout_id and s.archived_at is null
                                 and (s.kind = 'workout' or s.workout_exercise_id = m.workout_exercise_id) and (s.kind <> 'set' or s.set_id = m.set_id)
                                 and app.can_view(viewer, owner, 'workouts', s.audience)))))) $$;
revoke execute on function app.can_view_workout_media(uuid, uuid, uuid) from public;
grant execute on function app.can_view_workout_media(uuid, uuid, uuid) to swole_api;

-- What Storage asks, as the signed-in person: a schema of its own, since `authenticated` has no way
-- into app, sync or private. Not one of the API's exposed schemas.
create schema access;
grant usage on schema access to authenticated;
create function access.workout_media_file(name text) returns boolean language sql stable security definer set search_path = '' as $$
  select case when name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(-thumb)?\.(jpg|mp4)$'
    then app.can_view_workout_media((select auth.uid()), split_part(name, '/', 1)::uuid, left(split_part(name, '/', 2), 36)::uuid)
    else false end $$;
revoke execute on function access.workout_media_file(text) from public;
grant execute on function access.workout_media_file(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workout-media', 'workout-media', false, 31457280, array['image/jpeg', 'video/mp4'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy "workout-media: own folder, first party" on storage.objects for all to authenticated
  using (bucket_id = 'workout-media' and (storage.foldername(name))[1] = (select auth.uid())::text and coalesce((select auth.jwt()) ->> 'client_id', '') = '')
  with check (bucket_id = 'workout-media' and (storage.foldername(name))[1] = (select auth.uid())::text and coalesce((select auth.jwt()) ->> 'client_id', '') = '');
create policy "workout-media: whoever may see it, first party" on storage.objects for select to authenticated
  using (bucket_id = 'workout-media' and coalesce((select auth.jwt()) ->> 'client_id', '') = '' and access.workout_media_file(name));

-- ── posts ─────────────────────────────────────────────────────────────────────
-- An item carries the photos and videos of what it shows that its reader and its viewer may both see.
create or replace function app.social_items(viewer uuid, profile_owner uuid, before_at timestamptz, before_key text, lim jsonb,
                                 only_kind text default null, only_id uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with people as (
    select viewer as uid where profile_owner is null
    union
    select case when f.user_a = viewer then f.user_b else f.user_a end
    from app.friendships f
    where profile_owner is null and (f.user_a = viewer or f.user_b = viewer)
      and not exists (select 1 from app.friend_mutes m where m.owner_id = viewer and m.friend_id = case when f.user_a = viewer then f.user_b else f.user_a end)
    union
    select profile_owner where profile_owner is not null
  ),
  share_items as (
    select 'share' as kind, s.owner_id, s.id as item_id, s.created_at as at, s.workout_id, viewer as reader, to_jsonb(s) as share, s.kind as share_kind
    from app.shares s
    join people pe on pe.uid = s.owner_id
    join app.workouts w on w.owner_id = s.owner_id and w.id = s.workout_id
    where s.archived_at is null
      and (only_id is null or (only_kind = 'share' and s.id = only_id))
      and app.can_view(viewer, s.owner_id, 'workouts', s.audience)
  ),
  workout_items as (
    select 'workout' as kind, w.owner_id, w.id as item_id, w.started_at as at, w.id as workout_id, viewer as reader, null::jsonb as share, null::text as share_kind
    from app.workouts w
    join people pe on pe.uid = w.owner_id
    where w.ended_at is not null
      and (only_id is null or (only_kind = 'workout' and w.id = only_id))
      and app.can_view(viewer, w.owner_id, 'workouts', w.audience)
      -- A whole-workout share already shows it.
      and not exists (select 1 from share_items si where si.owner_id = w.owner_id and si.workout_id = w.id and si.share_kind = 'workout')
    union all
    select 'workout', w.owner_id, w.id, w.started_at, w.id, app.social_reader(viewer, w.owner_id, profile_owner), null::jsonb, null::text
    from app.companion_answers a
    join app.workouts w on w.owner_id = a.owner_id and w.id = a.workout_id
    where profile_owner is not null and a.companion_id = profile_owner and a.status = 'accepted' and only_id is null and w.ended_at is not null
      and app.can_view(app.social_reader(viewer, w.owner_id, profile_owner), w.owner_id, 'workouts', w.audience)
  ),
  everything as (select * from share_items union all select * from workout_items),
  page as (
    select *, kind || '.' || owner_id || '.' || item_id as key from everything
    where before_at is null or (at, kind || '.' || owner_id || '.' || item_id) < (before_at, before_key)
    order by at desc, kind || '.' || owner_id || '.' || item_id desc
    limit (lim ->> 'feedPage')::int
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'kind', e.kind, 'ownerId', e.owner_id, 'id', e.item_id, 'at', e.at, 'key', e.key,
      'share', e.share, 'workout', app.social_workout_rows(e.owner_id, e.workout_id),
      'media', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'exerciseInstanceId', m.workout_exercise_id, 'setId', m.set_id, 'kind', m.kind,
                                                             'width', m.width, 'height', m.height, 'durationMs', m.duration_ms) order by m.created_at, m.id)
                 from app.workout_media m
                 where m.owner_id = e.owner_id and m.workout_id = e.workout_id and m.uploaded_at is not null
                   and (e.share is null or e.share_kind = 'workout' or m.workout_exercise_id = (e.share ->> 'workout_exercise_id')::uuid)
                   and (e.share is null or e.share_kind <> 'set' or m.set_id = (e.share ->> 'set_id')::uuid)
                   and app.can_view_workout_media(e.reader, m.owner_id, m.id)
                   and (e.reader = viewer or app.can_view_workout_media(viewer, m.owner_id, m.id))), '[]'::jsonb),
      'showBody', app.can_view(e.reader, e.owner_id, 'body'),
      'showRecords', app.can_view(e.reader, e.owner_id, 'records')
                     and (select w.audience from app.workouts w where w.owner_id = e.owner_id and w.id = e.workout_id) <> 'only_me',
      'hideWeights', e.owner_id <> viewer and coalesce((select s.hide_weights_by_default from app.privacy_settings s where s.owner_id = e.owner_id), false),
      'cheers', (select count(*) from app.cheers c where c.item_owner_id = e.owner_id
                   and (case when e.kind = 'share' then c.share_id else c.workout_id end) = e.item_id and not app.social_blocked(viewer, c.user_id)),
      'cheered', exists (select 1 from app.cheers c where c.item_owner_id = e.owner_id
                   and (case when e.kind = 'share' then c.share_id else c.workout_id end) = e.item_id and c.user_id = viewer),
      'comments', (select count(*) from app.comments c where c.item_owner_id = e.owner_id
                     and (case when e.kind = 'share' then c.share_id else c.workout_id end) = e.item_id and c.deleted_at is null and not app.social_blocked(viewer, c.user_id)),
      'companions', coalesce((select jsonb_agg(a.companion_id) from app.companion_answers a
                       where a.owner_id = e.owner_id and a.workout_id = e.workout_id and a.status = 'accepted' and not app.social_blocked(viewer, a.companion_id)), '[]'::jsonb)
    ) order by e.at desc, e.key desc), '[]'::jsonb)
  from page e $$;
