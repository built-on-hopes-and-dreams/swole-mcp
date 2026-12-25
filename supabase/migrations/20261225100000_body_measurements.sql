-- Every body measurement in one table (ADR 0073): weight, height and the tape sites are rows of
-- app.body_measurements, and what can be measured is configuration (app.measurement_kinds, seeded from
-- BODY_MEASUREMENTS in packages/shared/src/body.ts). It replaces weigh_ins, circumference_readings,
-- measurement_sites, tracked_sites and profiles.stature_m; every row they hold is carried over with its id, and the old
-- tables are kept, set aside.
-- Not a command: purging is on, so nothing here is stamped or logged (phones take a new snapshot: SYNC_PROTOCOL 3).
select set_config('swole.purging', 'on', false);
-- The server still runs: nothing is written to these between the copy and the drop.
-- Behind a long transaction it gives up after 15 s and changes nothing, instead of holding everyone up; run again.
select set_config('lock_timeout', '15s', false);
do $$ begin
  lock table app.accounts, app.profiles, app.weigh_ins, app.circumference_readings, app.tracked_sites, app.workouts in access exclusive mode;
end $$;

create table app.measurement_kinds (                           -- lookup
  id text primary key, quantity_id text not null references app.quantities,   -- a value is in the quantity's SI unit
  sided boolean not null, posed boolean not null,             -- measured left and right; relaxed and flexed
  min_value double precision not null check (min_value > 0), max_value double precision not null,
  position smallint not null unique,
  check (max_value > min_value));
grant select on app.measurement_kinds to swole_api;
-- The seed writes these too; the rows below need them first.
insert into app.quantities (id, si) values ('body_mass', 'kg'), ('body_length', 'm') on conflict do nothing;
insert into app.measurement_kinds (id, quantity_id, sided, posed, min_value, max_value, position) values
  ('weight', 'body_mass', false, false, 20, 400, 0),
  ('height', 'body_length', false, false, 0.5, 2.75, 1),
  ('neck', 'body_length', false, false, 0.001, 3, 2),
  ('shoulders', 'body_length', false, false, 0.001, 3, 3),
  ('chest', 'body_length', false, false, 0.001, 3, 4),
  ('upper_arm', 'body_length', true, true, 0.001, 3, 5),
  ('forearm', 'body_length', false, false, 0.001, 3, 6),
  ('waist_navel', 'body_length', false, false, 0.001, 3, 7),
  ('waist_narrowest', 'body_length', false, false, 0.001, 3, 8),
  ('hips', 'body_length', false, false, 0.001, 3, 9),
  ('thigh', 'body_length', true, false, 0.001, 3, 10),
  ('calf', 'body_length', true, false, 0.001, 3, 11);

create table app.body_measurements (                          -- root; "latest weight at or before T" is one index probe
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  at timestamptz not null, utc_offset_min smallint not null check (utc_offset_min between -840 and 840),
  day date generated always as (((at at time zone 'UTC') + utc_offset_min * interval '1 minute')::date) stored,
  kind_id text not null references app.measurement_kinds,
  side text not null default 'none' check (side in ('none','left','right')),
  pose text not null default 'none' check (pose in ('none','relaxed','flexed')),
  value double precision not null check (value > 0 and value < 'Infinity'),   -- SI; the kind's own range by trigger
  method text not null default 'manual' check (method in ('scale','manual','estimate')),
  source_id uuid not null, external_id text,
  note text not null default '' check (char_length(note) <= 500),
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  foreign key (owner_id, source_id) references app.data_sources (owner_id, id));

-- ── the rows ──
insert into app.body_measurements (owner_id, id, at, utc_offset_min, kind_id, value, method, source_id, external_id, note, seq, version)
  select owner_id, id, at, utc_offset_min, 'weight', mass_kg, method, source_id, external_id, note, seq, version from app.weigh_ins;
insert into app.body_measurements (owner_id, id, at, utc_offset_min, kind_id, side, pose, value, source_id, note, seq, version)
  select owner_id, id, at, utc_offset_min, site_id, side, pose, length_m, source_id, note, seq, version from app.circumference_readings;
-- The profile kept one height and not when it was given: it takes the time onboarding ended, at the offset of the first weigh-in, asked beside it.
insert into app.body_measurements (owner_id, id, at, utc_offset_min, kind_id, value, source_id, seq, version)
  select p.owner_id, gen_random_uuid(), coalesce(p.onboarded_at, p.created_at),
         coalesce((select w.utc_offset_min from app.weigh_ins w where w.owner_id = p.owner_id order by w.at, w.id limit 1), 0),
         'height', p.stature_m, d.id, p.version, p.version
  from app.profiles p join app.data_sources d on d.owner_id = p.owner_id and d.kind = 'manual'
  where p.stature_m is not null;
do $$ begin
  if (select count(*) from app.body_measurements)
     <> (select count(*) from app.weigh_ins) + (select count(*) from app.circumference_readings) + (select count(*) from app.profiles where stature_m is not null) then
    raise exception 'a measurement was not carried over';
  end if;
end $$;

create unique index body_measurements_import on app.body_measurements (owner_id, source_id, external_id) where external_id is not null;
create index body_measurements_series on app.body_measurements (owner_id, kind_id, at desc);
create index body_measurements_day on app.body_measurements (owner_id, kind_id, day);
create index body_measurements_source on app.body_measurements (owner_id, source_id);

create table app.tracked_measurements (                       -- what a round of measurements asks for, in the user's order
  owner_id uuid not null references app.lifestyle_settings on delete cascade,
  kind_id text not null references app.measurement_kinds,
  side text not null default 'none' check (side in ('none','left','right')),
  pose text not null default 'none' check (pose in ('none','relaxed','flexed')),
  position smallint not null,
  seq bigint not null default 0, primary key (owner_id, kind_id, side, pose));
insert into app.tracked_measurements (owner_id, kind_id, side, pose, position, seq)
  select owner_id, site_id, side, pose, position, seq from app.tracked_sites;

-- A side only on kinds measured on each side, a pose only on posed ones.
create function app.check_measurement_shape() returns trigger language plpgsql set search_path = '' as $$
declare k app.measurement_kinds;
begin
  select * into k from app.measurement_kinds where id = new.kind_id;
  if (new.side <> 'none') <> k.sided or (new.pose <> 'none') <> k.posed then
    raise exception '% takes side % and pose %', new.kind_id, k.sided, k.posed using errcode = 'check_violation', constraint = tg_table_name || '__side__kind';
  end if;
  return new;
end $$;
create trigger a_measurement_shape before insert or update on app.body_measurements for each row execute function app.check_measurement_shape();
create trigger a_measurement_shape before insert or update on app.tracked_measurements for each row execute function app.check_measurement_shape();
create function app.check_measurement_range() returns trigger language plpgsql set search_path = '' as $$
declare k app.measurement_kinds;
begin
  select * into k from app.measurement_kinds where id = new.kind_id;
  if new.value < k.min_value or new.value > k.max_value then
    raise exception '% is between % and %', new.kind_id, k.min_value, k.max_value using errcode = 'check_violation', constraint = 'body_measurements__value__kind';
  end if;
  return new;
end $$;
create trigger a_measurement_range before insert or update of value, kind_id on app.body_measurements for each row execute function app.check_measurement_range();

-- ── what pointed at the old tables ──
alter table app.workouts drop constraint workouts_owner_id_body_mass_weigh_in_id_fkey;
alter table app.workouts add foreign key (owner_id, body_mass_weigh_in_id) references app.body_measurements (owner_id, id) on delete set null (body_mass_weigh_in_id);

-- What this replaces is set aside in old_measurements, rows and all, as the old app was in old_app: nothing is lost here,
-- and dropping it is a later migration, once its owner says so. Each row stays tied to its account, so deleting one
-- takes them along; they no longer hold on to a data source.
create schema old_measurements;
comment on schema old_measurements is 'Weigh-ins, tape readings and heights before body_measurements (ADR 0073), kept as they were. Nothing reads it.';
create table old_measurements.profile_stature as select owner_id, stature_m, version from app.profiles where stature_m is not null;
alter table old_measurements.profile_stature add primary key (owner_id), add foreign key (owner_id) references app.accounts on delete cascade;
create table old_measurements.stature_unit as select * from app.unit_preferences where quantity_id = 'stature';
alter table old_measurements.stature_unit add primary key (owner_id), add foreign key (owner_id) references app.accounts on delete cascade;
-- The changes to them as they were logged, before the log is rewritten below.
create table old_measurements.change_rows as select * from sync.change_rows
  where tbl in ('weigh_ins', 'circumference_readings', 'tracked_sites', 'profiles')
     or (tbl = 'unit_preferences' and row_key ->> 'quantity_id' = 'stature');
alter table old_measurements.change_rows add foreign key (owner_id) references app.accounts on delete cascade;

-- Height is shown in the unit of every other length (inches read as feet and inches): one choice, not two.
delete from app.unit_preferences where quantity_id = 'stature';
delete from app.units where quantity_id = 'stature';
delete from app.quantities where id = 'stature';

-- The change log follows, so changes from before can still be undone and listed.
update sync.change_rows set tbl = 'body_measurements', cols = array_replace(cols, 'mass_kg', 'value'),
    before = (before - 'mass_kg') || jsonb_build_object('value', before -> 'mass_kg', 'kind_id', 'weight', 'side', 'none', 'pose', 'none'),
    after = (after - 'mass_kg') || jsonb_build_object('value', after -> 'mass_kg', 'kind_id', 'weight', 'side', 'none', 'pose', 'none')
  where tbl = 'weigh_ins';
update sync.change_rows set tbl = 'body_measurements', cols = array_replace(array_replace(cols, 'length_m', 'value'), 'site_id', 'kind_id'),
    before = (before - 'length_m' - 'site_id') || jsonb_build_object('value', before -> 'length_m', 'kind_id', before -> 'site_id', 'method', 'manual', 'external_id', null),
    after = (after - 'length_m' - 'site_id') || jsonb_build_object('value', after -> 'length_m', 'kind_id', after -> 'site_id', 'method', 'manual', 'external_id', null)
  where tbl = 'circumference_readings';
update sync.change_rows set tbl = 'tracked_measurements', cols = array_replace(cols, 'site_id', 'kind_id'),
    row_key = (row_key - 'site_id') || jsonb_build_object('kind_id', row_key -> 'site_id'),
    before = (before - 'site_id') || jsonb_build_object('kind_id', before -> 'site_id'),
    after = (after - 'site_id') || jsonb_build_object('kind_id', after -> 'site_id')
  where tbl = 'tracked_sites';
update sync.change_rows set before = before - 'stature_m', after = after - 'stature_m', cols = array_remove(cols, 'stature_m'),
    system_only = system_only or coalesce(array_remove(cols, 'stature_m') <@ array['version'], false)
  where tbl = 'profiles';
delete from sync.change_rows where tbl = 'unit_preferences' and row_key ->> 'quantity_id' = 'stature';

update sync.change_sets set command = 'update_measurement' where command = 'update_weigh_in';
update sync.change_sets set command = 'delete_measurement' where command = 'delete_weigh_in';

-- ── the old tables are set aside ──
delete from sync.tables where name in ('weigh_ins', 'circumference_readings', 'tracked_sites');
do $$
declare name text;
begin
  foreach name in array array['weigh_ins', 'circumference_readings', 'tracked_sites', 'measurement_sites'] loop
    execute format('alter table app.%I disable trigger user', name);
    execute format('alter table app.%I set schema old_measurements', name);
  end loop;
end $$;
alter table old_measurements.weigh_ins drop constraint weigh_ins_owner_id_source_id_fkey;
alter table old_measurements.circumference_readings drop constraint circumference_readings_owner_id_source_id_fkey;
alter function app.check_site_shape() set schema old_measurements;
revoke all on schema old_measurements from public, anon, authenticated, service_role, swole_api;
revoke all on all tables in schema old_measurements from public, anon, authenticated, service_role, swole_api;
revoke all on function old_measurements.check_site_shape() from public;
alter table app.profiles drop column stature_m;               -- takes the check that named it along
alter table app.profiles add constraint profiles__onboarded_at__complete check (onboarded_at is null
  or (username is not null and display_name is not null and birth_date is not null and sex is not null));

-- BEGIN GENERATED registry (npm run db:registry from packages/shared/src/db/registry.ts)
insert into sync.tables (name, rank, root, root_fk, root_key, root_key_type, key_cols, read_class, write_scope, delete_mode, holds_catalogue) values
  ('tracked_measurements', 10, 'lifestyle_settings', null, null, 'uuid', array['owner_id','kind_id','side','pose'], 'health', null, 'hard', false),
  ('body_measurements', 14, null, null, null, null, array['owner_id','id'], 'health', 'write:body', 'hard', false);
select sync.register(name) from sync.tables where name in ('tracked_measurements', 'body_measurements') order by rank;
-- END GENERATED registry

-- What a friend may see of them, from the same rows.
create function app.latest_measurement(owner uuid, kind text) returns double precision language sql stable security definer set search_path = '' as $$
  select m.value from app.body_measurements m where m.owner_id = owner and m.kind_id = kind order by m.at desc, m.id desc limit 1 $$;
revoke execute on function app.latest_measurement(uuid, text) from public;

create or replace function app.social_lifestyle_rows(viewer uuid, owner uuid, data_kind text, from_day date, to_day date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when data_kind in ('diet', 'sleep', 'body') and app.can_view(viewer, owner, data_kind) then case data_kind
    when 'diet' then jsonb_build_object(
      'entries', coalesce((select jsonb_agg(jsonb_build_object(
          'food_entries', jsonb_build_array(to_jsonb(e)),
          'food_entry_quick_values', coalesce((select jsonb_agg(to_jsonb(q)) from app.food_entry_quick_values q where q.owner_id = e.owner_id and q.entry_id = e.id), '[]'::jsonb)))
        from app.food_entries e where e.owner_id = owner and e.day between from_day and to_day), '[]'::jsonb),
      'revisions', coalesce((select jsonb_agg(to_jsonb(r)) from app.food_revisions r
        where (r.owner_id, r.food_id, r.revision) in (select e.food_owner_id, e.food_id, e.food_revision from app.food_entries e
                                                     where e.owner_id = owner and e.day between from_day and to_day and e.food_id is not null)), '[]'::jsonb))
    when 'sleep' then jsonb_build_object(
      'sessions', coalesce((select jsonb_agg(jsonb_build_object(
          'sleep_sessions', jsonb_build_array(to_jsonb(ss)),
          'sleep_segments', coalesce((select jsonb_agg(to_jsonb(g)) from app.sleep_segments g where g.owner_id = ss.owner_id and g.session_id = ss.id), '[]'::jsonb),
          'sleep_session_vitals', coalesce((select jsonb_agg(to_jsonb(v)) from app.sleep_session_vitals v where v.owner_id = ss.owner_id and v.session_id = ss.id), '[]'::jsonb),
          'sleep_session_tags', '[]'::jsonb))
        from app.sleep_sessions ss where ss.owner_id = owner and ss.day between from_day and to_day), '[]'::jsonb),
      'manualSources', coalesce((select jsonb_agg(d.id) from app.data_sources d where d.owner_id = owner and d.kind = 'manual'), '[]'::jsonb))
    when 'body' then jsonb_build_object(
      'weighIns', coalesce((select jsonb_agg(to_jsonb(w)) from app.body_measurements w where w.owner_id = owner and w.kind_id = 'weight' and w.day between from_day and to_day), '[]'::jsonb),
      'sources', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind) order by d.seq, d.id) from app.data_sources d where d.owner_id = owner), '[]'::jsonb),
      'preferences', coalesce((select jsonb_agg(jsonb_build_object('dataKind', p.data_kind, 'sourceId', p.source_id)) from app.source_preferences p where p.owner_id = owner), '[]'::jsonb),
      'rateWindowDays', (select st.rate_window_days from app.lifestyle_settings st where st.owner_id = owner),
      'hideNumbers', (select st.hide_numbers from app.lifestyle_settings st where st.owner_id = owner))
  end end $$;

create or replace function app.social_profile(viewer uuid, uname text, lim jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p app.profiles; s app.privacy_settings; tier text; acct text; open boolean; can_body boolean;
begin
  select * into p from app.profiles where username = lower(uname) and onboarded_at is not null;
  if not found then return null; end if;
  tier := app.viewer_tier(viewer, p.owner_id);
  if tier = 'blocked' then return null; end if;
  select * into s from app.privacy_settings where owner_id = p.owner_id;
  acct := case when app.is_minor(p.owner_id) then 'private' else coalesce(s.account_visibility, 'private') end;
  open := tier in ('self', 'friend') or acct = 'public';
  can_body := app.can_view(viewer, p.owner_id, 'body');
  return jsonb_build_object(
    'user', app.social_card(viewer, p.owner_id, lim),
    'account', acct,
    'friendsCount', (select count(*) from app.friendships f where f.user_a = p.owner_id or f.user_b = p.owner_id),
    'bio', case when open and app.can_view(viewer, p.owner_id, 'bio') then nullif(s.bio, '') end,
    'open', open,
    'can', jsonb_build_object(
      'workouts', open and app.can_view(viewer, p.owner_id, 'workouts'),
      'records', open and app.can_view(viewer, p.owner_id, 'records'),
      'achievements', open and app.can_view(viewer, p.owner_id, 'achievements'),
      'stats', open and app.can_view(viewer, p.owner_id, 'stats'),
      'body', open and can_body,
      'friendsList', open and app.can_view(viewer, p.owner_id, 'friends_list'),
      'diet', open and app.can_view(viewer, p.owner_id, 'diet'),
      'sleep', open and app.can_view(viewer, p.owner_id, 'sleep'),
      'copy', tier = 'friend' and coalesce(s.allow_copy, false)),
    'body', case when open and can_body then jsonb_build_object(
      'bodyMassKg', app.latest_measurement(p.owner_id, 'weight'), 'statureM', app.latest_measurement(p.owner_id, 'height'), 'sex', p.sex) end,
    'muted', exists (select 1 from app.friend_mutes m where m.owner_id = viewer and m.friend_id = p.owner_id),
    'ownerId', p.owner_id);
end $$;

select set_config('swole.purging', '', false);
select set_config('lock_timeout', '0', false);
