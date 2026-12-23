-- Swole baseline (ADR 0047, build spec "Swole relational data model: final design" §2).
-- One squashed start: replaces every earlier migration. Blocks marked GENERATED are written by
-- `npm run db:registry` and `npm run db:checks` from packages/shared and checked by `npm run db:check`.
-- Lookup rows come from the generated seed supabase/seeds/00_lookups-<hash>.sql.
-- Needs PostgreSQL 15 or later (`nulls not distinct`, `on delete set null (col)`).
-- ════════════════════════════════════════════════════════════════════════════
-- 0. Extensions, schemas, roles
-- ════════════════════════════════════════════════════════════════════════════
create extension if not exists btree_gist;
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;  -- qualified everywhere: swole_api runs with an empty search_path

create schema app;      -- domain tables; NOT in Supabase's exposed schemas (Data API off for it)
create schema sync;     -- registry, change log, generic functions
create schema private;  -- jobs outbox

-- The API's login role. No BYPASSRLS: RLS applies to every query the API runs.
-- Password is set once by hand (alter role swole_api password '…'); it becomes the API's DATABASE_URL.
create role swole_api login noinherit nobypassrls;
alter role swole_api set timezone = 'UTC';
alter role swole_api set search_path = '';
alter role swole_api set statement_timeout = '15s';
grant usage on schema app, sync to swole_api;
grant usage on schema extensions to swole_api;                -- trigram search (find_foods)
revoke all on schema app, sync, private from public, anon, authenticated;

-- ════════════════════════════════════════════════════════════════════════════
-- 1. Lookup tables (global; rows from supabase/seeds/00_lookups.sql, generated from packages/shared)
--    Rows are never deleted (FKs restrict); a value leaves with retired_at.
-- ════════════════════════════════════════════════════════════════════════════
create table app.quantities (id text primary key, si text not null, retired_at timestamptz);
create table app.units (                                      -- a unit id can serve several quantities (kg: load, body_mass)
  quantity_id text not null references app.quantities, id text not null, retired_at timestamptz,
  primary key (quantity_id, id));
create table app.metrics (
  id text primary key, quantity_id text not null references app.quantities,  -- 'count' is a quantity row
  bit smallint not null unique check (bit between 0 and 62),                 -- position in metric_mask
  better text not null check (better in ('higher','lower')),
  load_role text check (load_role in ('external','added','assisting','bodyweight')),
  retired_at timestamptz,
  unique (id, quantity_id));
create table app.set_types (id text primary key, counts boolean not null, position smallint not null unique, retired_at timestamptz);
create table app.equipment (id text primary key, retired_at timestamptz);
create table app.exercise_categories (id text primary key, retired_at timestamptz);
create table app.movement_patterns (id text primary key, retired_at timestamptz);
create table app.muscles (                                    -- every slug muscleShareSchema accepts: leaf, group, legacy
  id text primary key, parent_id text references app.muscles,
  kind text not null check (kind in ('leaf','group','legacy')), retired_at timestamptz);
create table app.perf_metrics (id text primary key, scope text not null check (scope in ('set','session')), retired_at timestamptz);
create table app.agent_scopes (
  id text primary key, kind text not null check (kind in ('read','write')),
  requires text references app.agent_scopes, retired_at timestamptz);
create table app.audiences (id text primary key);
create table app.privacy_kinds (id text primary key, default_audience text not null references app.audiences);
create table app.privacy_kind_audiences (
  privacy_kind text references app.privacy_kinds, audience text references app.audiences,
  primary key (privacy_kind, audience));
create table app.audience_rules (                             -- generated truth table (spec section 9): 3×4×2×2 = 48 rows
  audience text references app.audiences,
  viewer_tier text check (viewer_tier in ('self','friend','other','blocked')),
  account_visibility text check (account_visibility in ('private','public')),
  owner_minor boolean,
  allowed boolean not null,
  primary key (audience, viewer_tier, account_visibility, owner_minor));
create table app.notification_kinds (id text primary key, default_push boolean not null, label text not null);
create table app.nutrients (                                  -- one row per nutrient column (NUTRIENTS)
  id text primary key, unit text not null check (unit in ('J','g','mg','ug')), position smallint not null unique);
create table app.nutrient_references (                        -- D-8: ICMR-NIN 2020 (default), US DRI, EU DRV; rows from data/nutrition/references
  reference_set text not null check (reference_set in ('icmr_nin_2020','us_dri','eu_drv')),
  nutrient_id text not null references app.nutrients,
  sex_basis text not null check (sex_basis in ('female','male')),
  age_from smallint not null, age_to smallint not null,
  kind text not null check (kind in ('rda','ai','ear')),
  amount double precision not null check (amount > 0),
  source text not null check (char_length(source) between 1 and 300),   -- document and table it was transcribed from
  primary key (reference_set, nutrient_id, sex_basis, age_from), check (age_to > age_from));
create table app.household_measures (id text primary key, default_basis_unit text not null check (default_basis_unit in ('g','ml','unit')));
create table app.food_sources (                               -- catalogue datasets and own-food origins
  id text primary key,                                        -- usda_fdc, usda_sr, cnf, cofid, bls, fsvo, indian_set, supplements, own, label, off, copy
  kind text not null check (kind in ('catalogue','own')),
  licence text not null, attribution text not null);
create table app.entry_origins (id text primary key);         -- search, barcode, label, words, recent, copy, stack, saved_meal, quick, agent
create table app.diet_types (id text primary key);            -- vegetarian, eggetarian, vegan, non_vegetarian
create table app.body_fat_methods (id text primary key);      -- scale, bia, dexa, calipers, navy, estimate
create table app.composition_kinds (id text primary key, quantity_id text not null references app.quantities); -- lean_mass, bone_mass, body_water (body_mass); bmr (power)
create table app.measurement_sites (id text primary key, sided boolean not null, posed boolean not null, position smallint not null unique);
create table app.photo_poses (id text primary key);           -- front, side, back
create table app.sleep_stages (id text primary key, asleep boolean not null); -- awake, light, deep, rem, asleep, out_of_bed
create table app.sleep_vitals (id text primary key, unit text not null);      -- min_hr_5m (bpm), hrv_rmssd (ms), respiratory_rate (/min), spo2_avg, spo2_min (ratio), skin_temp_delta (K)
create table app.sleep_tags (id text primary key, automatic boolean not null); -- late_caffeine, alcohol, late_meal, late_training (automatic); stress, illness, travel, screens
create table app.data_kinds (id text primary key);            -- sleep, weight, body_fat, body_composition, circumference, steps, cycle
create table app.reminder_kinds (id text primary key);        -- weigh_in, sleep_checkin, daily_stack (meal logging: meal_slots.reminder_time)
create table app.cycle_flows (id text primary key);           -- spotting, light, medium, heavy, unspecified
grant select on all tables in schema app to swole_api;        -- (only lookups exist at this point)

-- ════════════════════════════════════════════════════════════════════════════
-- 2. Accounts, profile, settings, devices, sources
--    Every owned table: owner_id first in the PK, seq (change number of the row's last write),
--    roots also version (newest seq anywhere in the aggregate). Both are stamped by trigger.
-- ════════════════════════════════════════════════════════════════════════════
create table app.accounts (                                   -- the tenant. A person (= auth.users.id) or the catalogue.
  id uuid primary key,
  kind text not null check (kind in ('person','catalogue')),
  created_at timestamptz not null default now(),
  check ((kind = 'catalogue') = (id = '00000000-0000-0000-0000-0000000000ca')));
insert into app.accounts (id, kind) values ('00000000-0000-0000-0000-0000000000ca', 'catalogue');
-- person accounts are deleted with their auth user (FK added in section 18; the auth schema is Supabase's)

create table app.profiles (                                   -- root; one per person
  owner_id uuid primary key references app.accounts on delete cascade,
  username text constraint profiles__username__taken unique check (username ~ '^[a-z][a-z0-9_]{2,19}$'),   -- a refusal names the field and why
  display_name text check (char_length(display_name) between 1 and 40),
  provider_avatar_url text,
  avatar_path text check (split_part(avatar_path, '/', 1) = owner_id::text),
  birth_date date check (birth_date >= date '1900-01-01'),
  sex text check (sex in ('female','male','unspecified')),
  stature_m double precision check (stature_m between 0.5 and 2.75),
  unit_system text not null default 'metric' check (unit_system in ('metric','imperial','custom')),
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  seq bigint not null default 0, version bigint not null default 0,
  check (onboarded_at is null or (username is not null and display_name is not null
         and birth_date is not null and sex is not null and stature_m is not null)));
-- body_mass_kg is gone (lifestyle 2.4): weight is a weigh_ins row; complete_onboarding requires one.

create table app.unit_preferences (                           -- profiles.units.custom, as rows
  owner_id uuid not null references app.profiles on delete cascade,
  quantity_id text not null, unit_id text not null,
  seq bigint not null default 0,
  primary key (owner_id, quantity_id),
  foreign key (quantity_id, unit_id) references app.units (quantity_id, id));

create table app.devices (                                    -- one per installed app; server-owned (written by API routes)
  owner_id uuid not null references app.accounts on delete cascade,
  id uuid not null,                                           -- install id made on the device, kept in secure storage
  platform text not null check (platform in ('android','ios','web','watch')),
  name text not null default '' check (char_length(name) <= 80),
  app_version text not null,
  push_token text unique,                                     -- replaces public.push_tokens
  first_seen_at timestamptz not null default now(), last_seen_at timestamptz not null default now(),
  primary key (owner_id, id));


create table app.consents (                                   -- DPDP evidence (X-7); written by app-only commands
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  purpose text not null check (purpose in ('terms','privacy','health_data','health_connect')),
  notice_version text not null check (char_length(notice_version) between 1 and 40),
  granted_at timestamptz not null, withdrawn_at timestamptz,
  seq bigint not null default 0, version bigint not null default 0,   -- a root: sync.stamp sets version (missing in the build spec)
  primary key (owner_id, id),
  check (withdrawn_at is null or withdrawn_at >= granted_at));
create unique index consents_one_open on app.consents (owner_id, purpose) where withdrawn_at is null;

create table app.privacy_settings (                           -- root; was social_settings.settings jsonb + bio
  owner_id uuid primary key references app.accounts on delete cascade,
  account_visibility text not null default 'private' check (account_visibility in ('private','public')),
  discoverable boolean not null default true,
  allow_copy boolean not null default true,
  hide_weights_by_default boolean not null default false,
  leaderboard boolean not null default false,
  bio text not null default '' check (char_length(bio) <= 160),
  seq bigint not null default 0, version bigint not null default 0);
create table app.privacy_audiences (
  owner_id uuid not null references app.privacy_settings on delete cascade,
  privacy_kind text not null, audience text not null,
  seq bigint not null default 0,
  primary key (owner_id, privacy_kind),
  foreign key (privacy_kind, audience) references app.privacy_kind_audiences);   -- "body can't go beyond Friends" is an FK
create table app.notification_preferences (
  owner_id uuid not null references app.privacy_settings on delete cascade,
  kind text not null references app.notification_kinds, push boolean not null,
  seq bigint not null default 0,
  primary key (owner_id, kind));

create table app.data_sources (                               -- where a fact came from (manual, agent, a Health Connect app…)
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,  -- id = uuidv5(owner, kind, package)
  kind text not null check (kind in ('manual','agent','health_connect','healthkit','cloud')),
  package_name text check (char_length(package_name) <= 200),
  label text not null check (char_length(label) between 1 and 80),
  seq bigint not null default 0, version bigint not null default 0,   -- a root: sync.stamp sets version (missing in the build spec)
  primary key (owner_id, id),
  check ((kind in ('manual')) = (package_name is null)));
create unique index data_sources_key on app.data_sources (owner_id, kind, coalesce(package_name, ''));

create table app.lifestyle_settings (                         -- root; lifestyle_prefs as columns (two devices merge per column)
  owner_id uuid primary key references app.accounts on delete cascade,
  diet_type text references app.diet_types,
  calc_basis text check (calc_basis in ('female','male')),    -- asked when sex is unspecified (2.6)
  activity_factor double precision check (activity_factor in (1.2, 1.375, 1.55, 1.725, 1.9)),
  step_target integer check (step_target between 0 and 100000),
  sleep_need_s integer check (sleep_need_s between 0 and 86400),
  measurement_cadence_days smallint check (measurement_cadence_days between 1 and 366),
  hide_numbers boolean not null default false,
  glass_m3 double precision check (glass_m3 > 0 and glass_m3 < 'Infinity'),
  bottle_m3 double precision check (bottle_m3 > 0 and bottle_m3 < 'Infinity'),
  protein_per_meal_g double precision check (protein_per_meal_g >= 0 and protein_per_meal_g < 'Infinity'),
  rate_window_days smallint not null default 14 check (rate_window_days in (14, 28)),
  cycle_markers_enabled boolean not null default false,
  workout_makes_training_day boolean not null default false,
  reference_set text not null default 'icmr_nin_2020' check (reference_set in ('icmr_nin_2020','us_dri','eu_drv')),  -- D-8: the set day totals are shown against
  seq bigint not null default 0, version bigint not null default 0);
create table app.work_days (
  owner_id uuid not null references app.lifestyle_settings on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),  -- ISO, Monday = 1
  seq bigint not null default 0, primary key (owner_id, weekday));
create table app.tracked_sites (
  owner_id uuid not null references app.lifestyle_settings on delete cascade,
  site_id text not null references app.measurement_sites,
  side text not null default 'none' check (side in ('none','left','right')),
  pose text not null default 'none' check (pose in ('none','relaxed','flexed')),
  position smallint not null,
  seq bigint not null default 0, primary key (owner_id, site_id, side, pose));
create table app.source_preferences (                         -- "one truth per day" (principle 8)
  owner_id uuid not null references app.lifestyle_settings on delete cascade,
  data_kind text not null references app.data_kinds, source_id uuid not null,
  seq bigint not null default 0, primary key (owner_id, data_kind),
  foreign key (owner_id, source_id) references app.data_sources (owner_id, id));
create index source_preferences_source on app.source_preferences (owner_id, source_id);
create table app.reminder_settings (                          -- X-11; routine reminders stay on routines
  owner_id uuid not null references app.lifestyle_settings on delete cascade,
  kind text not null references app.reminder_kinds,
  enabled boolean not null default false, local_time time,
  seq bigint not null default 0, primary key (owner_id, kind),
  check (not enabled or local_time is not null));
create table app.meal_slots (                                 -- root; renamable, movable (D-12)
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  usual_time time, position text collate "C" not null check (position ~ '^[0-9A-Za-z]+$'),
  reminder_time time,                                         -- X-11: the slot's meal-logging reminder, null = off (like routines.reminder_time)
  archived_at timestamptz,
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id));
-- ════════════════════════════════════════════════════════════════════════════
-- 3. Body weigh-ins come first: workouts reference the weigh-in they used
-- ════════════════════════════════════════════════════════════════════════════
create table app.weigh_ins (                                  -- root (B-1); "latest weigh-in at or before T" is one index probe
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  at timestamptz not null, utc_offset_min smallint not null check (utc_offset_min between -840 and 840),
  day date generated always as (((at at time zone 'UTC') + utc_offset_min * interval '1 minute')::date) stored,
  mass_kg double precision not null check (mass_kg between 20 and 400),
  method text not null check (method in ('scale','manual','estimate')),
  source_id uuid not null, external_id text,
  note text not null default '' check (char_length(note) <= 500),
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  foreign key (owner_id, source_id) references app.data_sources (owner_id, id));
create unique index weigh_ins_import on app.weigh_ins (owner_id, source_id, external_id) where external_id is not null;
create index weigh_ins_at on app.weigh_ins (owner_id, at desc);
create index weigh_ins_day on app.weigh_ins (owner_id, day);
create index weigh_ins_source on app.weigh_ins (owner_id, source_id);

-- ════════════════════════════════════════════════════════════════════════════
-- 4. Exercises: catalogue and own in one table, owner-first keys.
--    Catalogue rows: owner = catalogue account, id 'cat-…'. Own rows: owner = person, id = uuid text.
--    Every reference to an exercise stores exercise_id and a generated exercise_owner_id
--    (catalogue account for 'cat-…', else the row's owner), so the composite FK proves the
--    exercise is the catalogue's or the writer's own. Never another user's.
-- ════════════════════════════════════════════════════════════════════════════
create table app.catalog_releases (
  domain text not null check (domain in ('exercises','foods')), rev integer not null check (rev >= 1),
  released_at timestamptz not null default now(), primary key (domain, rev));

create table app.exercises (                                  -- root
  owner_id uuid not null references app.accounts on delete cascade,
  id text not null check (id ~ '^cat-[a-z0-9-]+$' or id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  body_fraction double precision not null default 0 check (body_fraction between 0 and 1),
  movement_pattern_id text not null default 'other' references app.movement_patterns,
  default_set_count smallint not null default 3 check (default_set_count between 1 and 20),
  description text not null default '' check (char_length(description) <= 4000),
  image_path text check (image_path ~ '^cat-[a-z0-9-]+\.(jpg|jpeg|png|webp)$'),
  forked_from_id text,                                        -- an exercise id (catalogue or a friend's); not an FK: a friend's row is another tenant
  replaced_by_id text check (replaced_by_id ~ '^cat-[a-z0-9-]+$'),
  catalog_rev integer,                                        -- catalogue rows: release that last changed it
  archived_at timestamptz,                                    -- own rows: delete = archive (history references it)
  updated_at timestamptz,                                     -- own rows: command's issued time, for "recently changed"
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  check ((owner_id = '00000000-0000-0000-0000-0000000000ca') = (id like 'cat-%')),
  check ((owner_id = '00000000-0000-0000-0000-0000000000ca') = (catalog_rev is not null)),
  check (owner_id = '00000000-0000-0000-0000-0000000000ca' or (image_path is null and replaced_by_id is null)));
create index exercises_catalog_rev on app.exercises (catalog_rev) where catalog_rev is not null;
create index exercises_name_trgm on app.exercises using gin (name extensions.gin_trgm_ops);
-- No unique name: duplicate own names are kept with a same_name notice (today's rule, ADR 0026).

-- Children carry the exercise's owner; catalogue children belong to the catalogue account.
create table app.exercise_aliases (
  owner_id uuid not null, exercise_id text not null, alias text not null check (char_length(alias) between 1 and 80),
  seq bigint not null default 0,
  primary key (owner_id, exercise_id, alias),
  foreign key (owner_id, exercise_id) references app.exercises on delete cascade);
create table app.exercise_muscles (
  owner_id uuid not null, exercise_id text not null, muscle_id text not null references app.muscles,
  share double precision not null check (share > 0 and share <= 1),
  seq bigint not null default 0,
  primary key (owner_id, exercise_id, muscle_id),
  foreign key (owner_id, exercise_id) references app.exercises on delete cascade);
create table app.exercise_category_links (
  owner_id uuid not null, exercise_id text not null, category_id text not null references app.exercise_categories,
  seq bigint not null default 0,
  primary key (owner_id, exercise_id, category_id),
  foreign key (owner_id, exercise_id) references app.exercises on delete cascade);
create table app.exercise_equipment (
  owner_id uuid not null, exercise_id text not null, equipment_id text not null references app.equipment,
  seq bigint not null default 0,
  primary key (owner_id, exercise_id, equipment_id),
  foreign key (owner_id, exercise_id) references app.exercises on delete cascade);
create table app.exercise_metrics (                           -- the exercise's columns (ADR 0022), order, starting value
  owner_id uuid not null, exercise_id text not null, metric_id text not null references app.metrics,
  position smallint not null check (position between 0 and 5),
  default_value double precision check (default_value >= 0 and default_value < 'Infinity'),
  seq bigint not null default 0,
  primary key (owner_id, exercise_id, metric_id),
  unique (owner_id, exercise_id, position) deferrable initially deferred,
  foreign key (owner_id, exercise_id) references app.exercises on delete cascade);
create table app.exercise_set_types (
  owner_id uuid not null, exercise_id text not null, set_type_id text not null references app.set_types,
  seq bigint not null default 0,
  primary key (owner_id, exercise_id, set_type_id),
  foreign key (owner_id, exercise_id) references app.exercises on delete cascade);
create table app.exercise_search_vectors (                    -- catalogue only (ADR 0027); shipped in catalogue pulls
  owner_id uuid not null default '00000000-0000-0000-0000-0000000000ca' check (owner_id = '00000000-0000-0000-0000-0000000000ca'),
  exercise_id text not null, model text not null, text_hash text not null, scale real not null, data bytea not null,
  primary key (owner_id, exercise_id),
  foreign key (owner_id, exercise_id) references app.exercises on delete cascade);

create table app.exercise_preferences (                       -- root: "my settings for this exercise"
  owner_id uuid not null references app.accounts on delete cascade,
  exercise_id text not null,
  exercise_owner_id uuid generated always as (case when exercise_id like 'cat-%' then '00000000-0000-0000-0000-0000000000ca'::uuid else owner_id end) stored,
  favorite boolean not null default false,
  note text not null default '' check (char_length(note) <= 2000),
  rest_s integer check (rest_s between 0 and 3600),
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, exercise_id),
  foreign key (exercise_owner_id, exercise_id) references app.exercises (owner_id, id));
create index exercise_preferences_exercise on app.exercise_preferences (exercise_owner_id, exercise_id);   -- FK index (structure test)
create table app.exercise_preference_units (
  owner_id uuid not null, exercise_id text not null, metric_id text not null, quantity_id text not null, unit_id text not null,
  seq bigint not null default 0,
  primary key (owner_id, exercise_id, metric_id),
  foreign key (owner_id, exercise_id) references app.exercise_preferences on delete cascade,
  foreign key (metric_id, quantity_id) references app.metrics (id, quantity_id),
  foreign key (quantity_id, unit_id) references app.units (quantity_id, id));

-- ════════════════════════════════════════════════════════════════════════════
-- 5. Templates. Same child shape as workouts (generated from one registry definition).
--    metric_mask: bit per declared column (metrics.bit). Sets carry the mask through a composite
--    FK with ON UPDATE CASCADE, and a CHECK refuses a value for an undeclared column.
-- ════════════════════════════════════════════════════════════════════════════
create table app.templates (                                  -- root
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  note text not null default '' check (char_length(note) <= 2000),
  created_at timestamptz not null,                            -- the command's issued time (client domain time)
  updated_at timestamptz not null,
  archived_at timestamptz,                                    -- delete = archive; workouts and routines keep pointing at it
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id));
create index templates_live on app.templates (owner_id, lower(name)) where archived_at is null;

create table app.template_exercises (
  owner_id uuid not null, id uuid not null, template_id uuid not null,
  position text collate "C" not null check (position ~ '^[0-9A-Za-z]+$'),   -- fractional key; ties ordered by id
  exercise_id text not null,
  exercise_owner_id uuid generated always as (case when exercise_id like 'cat-%' then '00000000-0000-0000-0000-0000000000ca'::uuid else owner_id end) stored,
  name text not null check (char_length(name) between 1 and 80),            -- snapshot
  note text not null default '' check (char_length(note) <= 2000),
  metric_mask bigint not null check (metric_mask > 0),
  seq bigint not null default 0,
  primary key (owner_id, id),
  unique (owner_id, id, metric_mask),
  unique (owner_id, id, template_id),
  foreign key (owner_id, template_id) references app.templates on delete cascade,
  foreign key (exercise_owner_id, exercise_id) references app.exercises (owner_id, id));
create index template_exercises_template on app.template_exercises (owner_id, template_id, position, id);
create index template_exercises_exercise on app.template_exercises (exercise_owner_id, exercise_id);

create table app.template_exercise_metrics (                  -- columns of the instance, order, display unit
  owner_id uuid not null, template_exercise_id uuid not null, template_id uuid not null, metric_id text not null,
  quantity_id text not null,
  position smallint not null check (position >= 0),
  display_unit_id text,                                       -- null = the user's unit
  seq bigint not null default 0,
  primary key (owner_id, template_exercise_id, metric_id),
  unique (owner_id, template_exercise_id, position) deferrable initially deferred,
  foreign key (owner_id, template_exercise_id, template_id) references app.template_exercises (owner_id, id, template_id) on delete cascade,
  foreign key (metric_id, quantity_id) references app.metrics (id, quantity_id),
  foreign key (quantity_id, display_unit_id) references app.units (quantity_id, id));
create table app.template_exercise_set_types (
  owner_id uuid not null, template_exercise_id uuid not null, template_id uuid not null, set_type_id text not null references app.set_types,
  seq bigint not null default 0,
  primary key (owner_id, template_exercise_id, set_type_id),
  foreign key (owner_id, template_exercise_id, template_id) references app.template_exercises (owner_id, id, template_id) on delete cascade);

create table app.template_sets (                              -- a planned set (never done)
  owner_id uuid not null, id uuid not null, template_id uuid not null, template_exercise_id uuid not null,
  position text collate "C" not null check (position ~ '^[0-9A-Za-z]+$'),
  set_type_id text not null default 'main',
  metric_mask bigint not null,
  -- BEGIN GENERATED metric columns: template_sets (npm run db:checks from METRICS)
  m_load double precision, m_added_load double precision, m_assistance double precision, m_reps double precision,
  m_duration double precision, m_rest double precision, m_distance double precision, m_pace double precision,
  m_body_mass double precision, m_speed double precision, m_calories double precision, m_level double precision,
  m_height double precision,
  -- END GENERATED metric columns: template_sets
  rest_s integer check (rest_s between 0 and 3600),           -- rest after the set; null = none
  note text not null default '' check (char_length(note) <= 500),
  seq bigint not null default 0,
  primary key (owner_id, id),
  foreign key (owner_id, template_exercise_id, metric_mask) references app.template_exercises (owner_id, id, metric_mask) on update cascade on delete cascade,
  foreign key (owner_id, template_exercise_id, set_type_id) references app.template_exercise_set_types (owner_id, template_exercise_id, set_type_id),
  foreign key (owner_id, template_exercise_id, template_id) references app.template_exercises (owner_id, id, template_id) on delete cascade,
  -- BEGIN GENERATED metric values: template_sets (npm run db:checks from METRICS, bit order: finite, >= 0, and only for declared columns)
  constraint template_sets__values check (
        (m_load       is null or (m_load       >= 0 and m_load       <= 2000 and metric_mask & 1    <> 0))
    and (m_added_load is null or (m_added_load >= 0 and m_added_load <= 2000 and metric_mask & 2    <> 0))
    and (m_assistance is null or (m_assistance >= 0 and m_assistance < 'Infinity' and metric_mask & 4    <> 0))
    and (m_reps       is null or (m_reps       >= 0 and m_reps       <= 1000 and m_reps       = trunc(m_reps) and metric_mask & 8    <> 0))
    and (m_duration   is null or (m_duration   >= 0 and m_duration   <= 86400 and metric_mask & 16   <> 0))
    and (m_rest       is null or (m_rest       >= 0 and m_rest       < 'Infinity' and metric_mask & 32   <> 0))
    and (m_distance   is null or (m_distance   >= 0 and m_distance   <= 1000000 and metric_mask & 64   <> 0))
    and (m_pace       is null or (m_pace       >= 0 and m_pace       < 'Infinity' and metric_mask & 128  <> 0))
    and (m_body_mass  is null or (m_body_mass  >= 0 and m_body_mass  < 'Infinity' and metric_mask & 256  <> 0))
    and (m_speed      is null or (m_speed      >= 0 and m_speed      < 'Infinity' and metric_mask & 512  <> 0))
    and (m_calories   is null or (m_calories   >= 0 and m_calories   < 'Infinity' and metric_mask & 1024 <> 0))
    and (m_level      is null or (m_level      >= 0 and m_level      < 'Infinity' and metric_mask & 2048 <> 0))
    and (m_height     is null or (m_height     >= 0 and m_height     < 'Infinity' and metric_mask & 4096 <> 0)))
  -- END GENERATED metric values: template_sets
);
create index template_sets_instance on app.template_sets (owner_id, template_exercise_id, position, id);
create index template_sets_template on app.template_sets (owner_id, template_id);

-- ════════════════════════════════════════════════════════════════════════════
-- 6. Routines (occurrences stay derived: resolveRoutine, ADR 0025)
-- ════════════════════════════════════════════════════════════════════════════
create table app.routines (                                   -- root
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  note text not null default '' check (char_length(note) <= 2000),
  schedule_kind text not null check (schedule_kind in ('weekly','rotation')),
  missed_policy text not null default 'skip' check (missed_policy in ('skip','carry','carry-extend')),
  start_date date not null, end_date date,
  time_zone text not null check (char_length(time_zone) between 1 and 64),  -- IANA; validated by the shared schema
  reminder_time time,
  plan_from date,
  ended_at timestamptz,
  created_at timestamptz not null, updated_at timestamptz not null,
  archived_at timestamptz,
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  unique (owner_id, id, schedule_kind),
  check (end_date is null or end_date >= start_date),
  check (missed_policy <> 'carry-extend' or end_date is not null));   -- today's routineProblem 'open-carry-extend'
create table app.routine_weekly_days (                        -- weekly: one template per weekday
  owner_id uuid not null, routine_id uuid not null,
  schedule_kind text not null default 'weekly' check (schedule_kind = 'weekly'),
  weekday smallint not null check (weekday between 1 and 7),
  template_id uuid not null,
  seq bigint not null default 0,
  primary key (owner_id, routine_id, weekday),
  foreign key (owner_id, routine_id, schedule_kind) references app.routines (owner_id, id, schedule_kind) on delete cascade,
  foreign key (owner_id, template_id) references app.templates (owner_id, id));
create index routine_weekly_days_template on app.routine_weekly_days (owner_id, template_id);
create table app.routine_rotation_days (                      -- rotation: training weekdays
  owner_id uuid not null, routine_id uuid not null,
  schedule_kind text not null default 'rotation' check (schedule_kind = 'rotation'),
  weekday smallint not null check (weekday between 1 and 7),
  seq bigint not null default 0,
  primary key (owner_id, routine_id, weekday),
  foreign key (owner_id, routine_id, schedule_kind) references app.routines (owner_id, id, schedule_kind) on delete cascade);
create table app.routine_rotation_steps (                     -- rotation: the sequence (a template may repeat)
  owner_id uuid not null, routine_id uuid not null,
  schedule_kind text not null default 'rotation' check (schedule_kind = 'rotation'),
  step smallint not null check (step between 0 and 29),       -- index in the sequence; the editor saves the list whole
  template_id uuid not null,
  seq bigint not null default 0,
  primary key (owner_id, routine_id, step),
  foreign key (owner_id, routine_id, schedule_kind) references app.routines (owner_id, id, schedule_kind) on delete cascade,
  foreign key (owner_id, template_id) references app.templates (owner_id, id));
create index routine_rotation_steps_template on app.routine_rotation_steps (owner_id, template_id);
create table app.routine_history (                            -- what happened before a replan; today's list exactly
  owner_id uuid not null, routine_id uuid not null,
  ordinal smallint not null check (ordinal between 0 and 2999),
  date date not null, template_id uuid not null,
  status text not null check (status in ('done','missed','skipped')),
  seq bigint not null default 0,
  primary key (owner_id, routine_id, ordinal),
  foreign key (owner_id, routine_id) references app.routines on delete cascade,
  foreign key (owner_id, template_id) references app.templates (owner_id, id));
create index routine_history_template on app.routine_history (owner_id, template_id);

-- ════════════════════════════════════════════════════════════════════════════
-- 7. Workouts (a running workout is a row with ended_at null)
-- ════════════════════════════════════════════════════════════════════════════
create table app.workouts (                                   -- root
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) <= 80),   -- '' allowed while running
  note text not null default '' check (char_length(note) <= 4000),
  started_at timestamptz not null,
  utc_offset_min smallint not null check (utc_offset_min between -840 and 840),  -- offset of startedAt (ISO with offset today)
  day date generated always as (((started_at at time zone 'UTC') + utc_offset_min * interval '1 minute')::date) stored,
  ended_at timestamptz,                                       -- null = running
  template_id uuid, template_version bigint,                  -- was templateId / templateUpdatedAt
  routine_id uuid, routine_occurrence integer check (routine_occurrence between 0 and 100000),
  body_mass_kg double precision check (body_mass_kg between 20 and 400),  -- latest weigh-in at or before started_at, taken at finish
  body_mass_weigh_in_id uuid,
  audience text not null default 'default' check (audience in ('default','only_me','friends','everyone')),
  updated_at timestamptz not null,
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  check (ended_at is null or ended_at >= started_at),
  -- BEGIN GENERATED workout length: workouts (npm run db:checks from WORKOUT_MAX_MS; O6: a workout lasts at most this long)
  constraint workouts__ended_at__max_length check (ended_at is null or ended_at <= started_at + interval '86400 seconds'),
  -- END GENERATED workout length: workouts
  check (ended_at is null or char_length(name) >= 1),
  check ((routine_id is null) = (routine_occurrence is null)),
  foreign key (owner_id, template_id) references app.templates (owner_id, id),
  foreign key (owner_id, routine_id) references app.routines (owner_id, id),
  foreign key (owner_id, body_mass_weigh_in_id) references app.weigh_ins (owner_id, id) on delete set null (body_mass_weigh_in_id));
create index workouts_started on app.workouts (owner_id, started_at desc, id desc);
create index workouts_day on app.workouts (owner_id, day);
create index workouts_template on app.workouts (owner_id, template_id) where template_id is not null;
create index workouts_routine on app.workouts (owner_id, routine_id, routine_occurrence) where routine_id is not null;
create index workouts_running on app.workouts (owner_id) where ended_at is null;
create index workouts_weigh_in on app.workouts (owner_id, body_mass_weigh_in_id) where body_mass_weigh_in_id is not null;

create table app.workout_exercises (
  owner_id uuid not null, id uuid not null, workout_id uuid not null,
  position text collate "C" not null check (position ~ '^[0-9A-Za-z]+$'),
  exercise_id text not null,
  exercise_owner_id uuid generated always as (case when exercise_id like 'cat-%' then '00000000-0000-0000-0000-0000000000ca'::uuid else owner_id end) stored,
  name text not null check (char_length(name) between 1 and 80),
  note text not null default '' check (char_length(note) <= 2000),
  template_exercise_id uuid,                                  -- the planned instance it came from (replaces ADR 0023 id reuse)
  metric_mask bigint not null check (metric_mask > 0),
  seq bigint not null default 0,
  primary key (owner_id, id),
  unique (owner_id, id, metric_mask),
  unique (owner_id, id, workout_id),
  foreign key (owner_id, workout_id) references app.workouts on delete cascade,
  foreign key (exercise_owner_id, exercise_id) references app.exercises (owner_id, id),
  foreign key (owner_id, template_exercise_id) references app.template_exercises (owner_id, id) on delete set null (template_exercise_id));
create index workout_exercises_workout on app.workout_exercises (owner_id, workout_id, position, id);
create index workout_exercises_history on app.workout_exercises (owner_id, exercise_id);        -- history, records, charts
create index workout_exercises_exercise_fk on app.workout_exercises (exercise_owner_id, exercise_id);
create index workout_exercises_template on app.workout_exercises (owner_id, template_exercise_id) where template_exercise_id is not null;

create table app.workout_exercise_metrics (
  owner_id uuid not null, workout_exercise_id uuid not null, workout_id uuid not null, metric_id text not null,
  quantity_id text not null,
  position smallint not null check (position >= 0),
  display_unit_id text,
  seq bigint not null default 0,
  primary key (owner_id, workout_exercise_id, metric_id),
  unique (owner_id, workout_exercise_id, position) deferrable initially deferred,
  foreign key (owner_id, workout_exercise_id, workout_id) references app.workout_exercises (owner_id, id, workout_id) on delete cascade,
  foreign key (metric_id, quantity_id) references app.metrics (id, quantity_id),
  foreign key (quantity_id, display_unit_id) references app.units (quantity_id, id));
create table app.workout_exercise_set_types (
  owner_id uuid not null, workout_exercise_id uuid not null, workout_id uuid not null, set_type_id text not null references app.set_types,
  seq bigint not null default 0,
  primary key (owner_id, workout_exercise_id, set_type_id),
  foreign key (owner_id, workout_exercise_id, workout_id) references app.workout_exercises (owner_id, id, workout_id) on delete cascade);

create table app.workout_sets (
  owner_id uuid not null, id uuid not null, workout_id uuid not null, workout_exercise_id uuid not null,
  position text collate "C" not null check (position ~ '^[0-9A-Za-z]+$'),
  set_type_id text not null default 'main',
  metric_mask bigint not null,
  -- BEGIN GENERATED metric columns: workout_sets (npm run db:checks from METRICS)
  m_load double precision, m_added_load double precision, m_assistance double precision, m_reps double precision,
  m_duration double precision, m_rest double precision, m_distance double precision, m_pace double precision,
  m_body_mass double precision, m_speed double precision, m_calories double precision, m_level double precision,
  m_height double precision,
  -- END GENERATED metric columns: workout_sets
  rest_s integer check (rest_s between 0 and 3600),
  note text not null default '' check (char_length(note) <= 500),
  done_at timestamptz,                                        -- null = not done
  template_set_id uuid,                                       -- the planned set it came from
  seq bigint not null default 0,
  primary key (owner_id, id),
  unique (owner_id, id, workout_exercise_id),
  foreign key (owner_id, workout_exercise_id, metric_mask) references app.workout_exercises (owner_id, id, metric_mask) on update cascade on delete cascade,
  foreign key (owner_id, workout_exercise_id, workout_id) references app.workout_exercises (owner_id, id, workout_id) on delete cascade,
  foreign key (owner_id, workout_exercise_id, set_type_id) references app.workout_exercise_set_types (owner_id, workout_exercise_id, set_type_id),
  foreign key (owner_id, template_set_id) references app.template_sets (owner_id, id) on delete set null (template_set_id),
  -- BEGIN GENERATED metric values: workout_sets (npm run db:checks from METRICS, bit order: finite, >= 0, and only for declared columns)
  constraint workout_sets__values check (
        (m_load       is null or (m_load       >= 0 and m_load       <= 2000 and metric_mask & 1    <> 0))
    and (m_added_load is null or (m_added_load >= 0 and m_added_load <= 2000 and metric_mask & 2    <> 0))
    and (m_assistance is null or (m_assistance >= 0 and m_assistance < 'Infinity' and metric_mask & 4    <> 0))
    and (m_reps       is null or (m_reps       >= 0 and m_reps       <= 1000 and m_reps       = trunc(m_reps) and metric_mask & 8    <> 0))
    and (m_duration   is null or (m_duration   >= 0 and m_duration   <= 86400 and metric_mask & 16   <> 0))
    and (m_rest       is null or (m_rest       >= 0 and m_rest       < 'Infinity' and metric_mask & 32   <> 0))
    and (m_distance   is null or (m_distance   >= 0 and m_distance   <= 1000000 and metric_mask & 64   <> 0))
    and (m_pace       is null or (m_pace       >= 0 and m_pace       < 'Infinity' and metric_mask & 128  <> 0))
    and (m_body_mass  is null or (m_body_mass  >= 0 and m_body_mass  < 'Infinity' and metric_mask & 256  <> 0))
    and (m_speed      is null or (m_speed      >= 0 and m_speed      < 'Infinity' and metric_mask & 512  <> 0))
    and (m_calories   is null or (m_calories   >= 0 and m_calories   < 'Infinity' and metric_mask & 1024 <> 0))
    and (m_level      is null or (m_level      >= 0 and m_level      < 'Infinity' and metric_mask & 2048 <> 0))
    and (m_height     is null or (m_height     >= 0 and m_height     < 'Infinity' and metric_mask & 4096 <> 0)))
  -- END GENERATED metric values: workout_sets
);
create index workout_sets_instance on app.workout_sets (owner_id, workout_exercise_id, position, id);
create index workout_sets_workout on app.workout_sets (owner_id, workout_id);
create index workout_sets_template_set on app.workout_sets (owner_id, template_set_id) where template_set_id is not null;

create table app.workout_records (                            -- medals as events (ADR 0024)
  owner_id uuid not null, id uuid not null,                   -- uuidv5(workout, instance, set|'session', perf metric)
  workout_id uuid not null, workout_exercise_id uuid not null, set_id uuid,   -- set null = session total
  exercise_id text not null,                                  -- copy of the instance's exercise, for board queries (trigger-checked)
  perf_metric_id text not null references app.perf_metrics,
  value double precision not null check (value < 'Infinity' and value > '-Infinity'),
  rank smallint not null check (rank between 1 and 3),
  seq bigint not null default 0,
  primary key (owner_id, id),
  unique nulls not distinct (owner_id, workout_exercise_id, perf_metric_id, set_id),
  foreign key (owner_id, workout_exercise_id, workout_id) references app.workout_exercises (owner_id, id, workout_id) on delete cascade,
  foreign key (owner_id, set_id, workout_exercise_id) references app.workout_sets (owner_id, id, workout_exercise_id) on delete cascade);
create index workout_records_board on app.workout_records (owner_id, exercise_id, perf_metric_id);
create index workout_records_workout on app.workout_records (owner_id, workout_id);

create table app.workout_companions (                         -- "trained together" (S11): the owner's tag; the answer is server-owned
  owner_id uuid not null, workout_id uuid not null,
  companion_id uuid not null references app.accounts on delete cascade,
  seq bigint not null default 0,
  primary key (owner_id, workout_id, companion_id),
  foreign key (owner_id, workout_id) references app.workouts on delete cascade,
  check (companion_id <> owner_id));
create index workout_companions_companion on app.workout_companions (companion_id);
-- ════════════════════════════════════════════════════════════════════════════
-- 8. Social. Shares are synced (the owner's posts); the rest is server-owned and written
--    only through app.social_* security-definer functions called by server-only commands.
--    An "item" is a share or a workout: two nullable FK pairs, exactly one set.
-- ════════════════════════════════════════════════════════════════════════════
create table app.shares (                                     -- root; agents never write (ADR 0029)
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  kind text not null check (kind in ('set','exercise','workout')),
  workout_id uuid not null, workout_exercise_id uuid, set_id uuid,
  caption text not null default '' check (caption = btrim(caption) and char_length(caption) <= 280),
  audience text not null check (audience in ('friends','everyone')),
  include_note boolean not null default false, hide_weights boolean not null default false,
  content_key text not null default '' check (char_length(content_key) <= 40),
  created_at timestamptz not null, updated_at timestamptz not null,
  archived_at timestamptz,                                    -- today's deleted_at: taken down, cheers kept
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  foreign key (owner_id, workout_id) references app.workouts on delete cascade,
  foreign key (owner_id, workout_exercise_id, workout_id) references app.workout_exercises (owner_id, id, workout_id) on delete cascade,
  foreign key (owner_id, set_id, workout_exercise_id) references app.workout_sets (owner_id, id, workout_exercise_id) on delete cascade,
  check ((kind = 'workout') = (workout_exercise_id is null)),
  check ((kind = 'set') = (set_id is not null)));
create index shares_workout on app.shares (owner_id, workout_id);
create index shares_feed on app.shares (owner_id, created_at desc) where archived_at is null;
create index shares_instance on app.shares (owner_id, workout_exercise_id) where workout_exercise_id is not null;
create index shares_set on app.shares (owner_id, set_id) where set_id is not null;

create table app.friend_requests (
  id uuid primary key,
  from_id uuid not null references app.accounts on delete cascade, to_id uuid not null references app.accounts on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled','expired')),
  created_at timestamptz not null default now(), answered_at timestamptz,
  check (from_id <> to_id));
create unique index friend_requests_open on app.friend_requests (from_id, to_id) where status in ('pending','declined');
create index friend_requests_to on app.friend_requests (to_id, status);
create table app.friendships (
  user_a uuid not null references app.accounts on delete cascade, user_b uuid not null references app.accounts on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b), check (user_a < user_b));
create index friendships_b on app.friendships (user_b);
create table app.friend_mutes (                               -- replaces muted_by_a / muted_by_b
  owner_id uuid not null, friend_id uuid not null,
  pair_a uuid generated always as (least(owner_id, friend_id)) stored,
  pair_b uuid generated always as (greatest(owner_id, friend_id)) stored,
  created_at timestamptz not null default now(),
  primary key (owner_id, friend_id),
  foreign key (pair_a, pair_b) references app.friendships (user_a, user_b) on delete cascade);  -- unfriending drops the mute
create index friend_mutes_pair on app.friend_mutes (pair_a, pair_b);
create table app.blocks (
  blocker_id uuid not null references app.accounts on delete cascade, blocked_id uuid not null references app.accounts on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id), check (blocker_id <> blocked_id));
create index blocks_blocked on app.blocks (blocked_id);
create table app.companion_answers (                          -- the tagged friend's answer; no row = pending
  owner_id uuid not null, workout_id uuid not null, companion_id uuid not null,
  status text not null check (status in ('accepted','declined')), answered_at timestamptz not null default now(),
  primary key (owner_id, workout_id, companion_id),
  foreign key (owner_id, workout_id, companion_id) references app.workout_companions (owner_id, workout_id, companion_id) on delete cascade);
create index companion_answers_companion on app.companion_answers (companion_id, status);
create table app.cheers (
  id uuid primary key, item_owner_id uuid not null, share_id uuid, workout_id uuid,
  user_id uuid not null references app.accounts on delete cascade,
  created_at timestamptz not null default now(),
  foreign key (item_owner_id, share_id) references app.shares (owner_id, id) on delete cascade,
  foreign key (item_owner_id, workout_id) references app.workouts (owner_id, id) on delete cascade,
  check (num_nonnulls(share_id, workout_id) = 1));
create unique index cheers_one on app.cheers (item_owner_id, share_id, workout_id, user_id) nulls not distinct;
create index cheers_user on app.cheers (user_id);
create index cheers_workout on app.cheers (item_owner_id, workout_id) where workout_id is not null;   -- FK index (structure test)
create table app.comments (
  id uuid primary key, item_owner_id uuid not null, share_id uuid, workout_id uuid,
  user_id uuid not null references app.accounts on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now(), deleted_at timestamptz,
  foreign key (item_owner_id, share_id) references app.shares (owner_id, id) on delete cascade,
  foreign key (item_owner_id, workout_id) references app.workouts (owner_id, id) on delete cascade,
  check (num_nonnulls(share_id, workout_id) = 1));
create index comments_item on app.comments (item_owner_id, share_id, workout_id, created_at);
create index comments_user on app.comments (user_id);
create index comments_workout on app.comments (item_owner_id, workout_id) where workout_id is not null;   -- FK index (structure test)
create table app.reports (
  id uuid primary key,
  reporter_id uuid not null references app.accounts on delete cascade,
  target_id uuid not null references app.accounts on delete cascade,
  item_owner_id uuid, share_id uuid, workout_id uuid,
  comment_id uuid references app.comments on delete set null,
  reason text not null check (reason in ('spam','harassment','inappropriate','impersonation','other')),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'open' check (status in ('open','actioned','dismissed')),
  created_at timestamptz not null default now(), reviewed_at timestamptz,
  foreign key (item_owner_id, share_id) references app.shares (owner_id, id) on delete set null (share_id),
  foreign key (item_owner_id, workout_id) references app.workouts (owner_id, id) on delete set null (workout_id),
  check (num_nonnulls(share_id, workout_id) <= 1));
create index reports_status on app.reports (status, created_at desc);
create index reports_reporter on app.reports (reporter_id);                                             -- FK indexes (structure test)
create index reports_target on app.reports (target_id);
create index reports_comment on app.reports (comment_id) where comment_id is not null;
create index reports_share on app.reports (item_owner_id, share_id) where share_id is not null;
create index reports_workout on app.reports (item_owner_id, workout_id) where workout_id is not null;
create table app.notifications (
  id uuid primary key,
  recipient_id uuid not null references app.accounts on delete cascade,
  kind text not null references app.notification_kinds,
  actor_id uuid not null references app.accounts on delete cascade,
  item_owner_id uuid, share_id uuid, workout_id uuid, companion_id uuid,
  created_at timestamptz not null default now(), read_at timestamptz, pushed_at timestamptz,
  push_due boolean not null default true,
  foreign key (item_owner_id, share_id) references app.shares (owner_id, id) on delete cascade,
  foreign key (item_owner_id, workout_id) references app.workouts (owner_id, id) on delete cascade,
  foreign key (item_owner_id, workout_id, companion_id) references app.workout_companions (owner_id, workout_id, companion_id) on delete cascade,
  check (num_nonnulls(share_id, workout_id) <= 1),                                    -- an item is a share XOR a workout (or none)
  check ((item_owner_id is null) = (share_id is null and workout_id is null)),
  check (companion_id is null or workout_id is not null));
create unique index notifications_one on app.notifications (recipient_id, kind, actor_id, share_id, workout_id) nulls not distinct;
create index notifications_recipient on app.notifications (recipient_id, created_at desc);
create index notifications_actor on app.notifications (actor_id);                                       -- FK indexes (structure test)
create index notifications_share on app.notifications (item_owner_id, share_id) where share_id is not null;
create index notifications_workout on app.notifications (item_owner_id, workout_id, companion_id) where workout_id is not null;

-- ════════════════════════════════════════════════════════════════════════════
-- 9. Who may act for a user (agents now; coaches later use principal_kind 'user')
-- ════════════════════════════════════════════════════════════════════════════
create table app.access_grants (                              -- was agent_access; server-owned
  owner_id uuid not null references app.accounts on delete cascade,
  principal_kind text not null check (principal_kind in ('agent')),
  principal_id text not null check (char_length(principal_id) between 1 and 200),  -- OAuth client_id
  display_name text not null default '' check (char_length(display_name) <= 80),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  last_used_at timestamptz,
  primary key (owner_id, principal_kind, principal_id));
create table app.access_grant_scopes (
  owner_id uuid not null, principal_kind text not null, principal_id text not null,
  scope_id text not null references app.agent_scopes,
  primary key (owner_id, principal_kind, principal_id, scope_id),
  foreign key (owner_id, principal_kind, principal_id) references app.access_grants on delete cascade);
-- ════════════════════════════════════════════════════════════════════════════
-- 10. Diet. Foods are immutable revisions; an entry points at (food, revision), so past logs
--     never move (D-2) and nothing is copied per entry. Catalogue foods: owner = catalogue,
--     id 'f-…'. Own foods (food, supplement, recipe): owner = person, id = uuid text.
--     NUTRIENT COLUMNS (generated from NUTRIENTS; unit in the name; per basis_amount; null = not measured)
--     are written below as the list NUTRIENTS; every column is: double precision check (x >= 0 and x < 'Infinity').
-- ════════════════════════════════════════════════════════════════════════════
create table app.foods (                                      -- root
  owner_id uuid not null references app.accounts on delete cascade,
  id text not null check (id ~ '^f-[a-z0-9-]+$' or id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  kind text not null check (kind in ('food','supplement','recipe')),
  current_revision integer not null check (current_revision >= 1),
  barcode text check (barcode ~ '^[0-9]{8,14}$'),
  source_id text not null references app.food_sources,
  source_ref text check (char_length(source_ref) <= 120),     -- off: barcode; copy: the catalogue food id
  family_id text check (family_id ~ '^fam-[a-z0-9-]+$'),      -- catalogue duplicates grouped (lifestyle 2.5); the family's name is its main food's
  family_main boolean not null default false,
  replaced_by_id text check (replaced_by_id ~ '^f-[a-z0-9-]+$'),
  catalog_rev integer,
  archived_at timestamptz,
  updated_at timestamptz,
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  check ((owner_id = '00000000-0000-0000-0000-0000000000ca') = (id like 'f-%')),
  check ((owner_id = '00000000-0000-0000-0000-0000000000ca') = (catalog_rev is not null)),
  check (owner_id = '00000000-0000-0000-0000-0000000000ca' or (family_id is null and replaced_by_id is null)),
  check (kind <> 'recipe' or source_id in ('own','indian_set')),   -- the Indian set is written as recipes from the open tables (O-1 (b))
  check (not family_main or family_id is not null));
create index foods_own_barcode on app.foods (owner_id, barcode) where barcode is not null;
create index foods_catalog_barcode on app.foods (barcode) where catalog_rev is not null and barcode is not null;
create index foods_catalog_rev on app.foods (catalog_rev) where catalog_rev is not null;
create index foods_family on app.foods (owner_id, family_id) where family_id is not null;

create table app.food_revisions (                             -- immutable once inserted (guard trigger)
  owner_id uuid not null, food_id text not null, revision integer not null check (revision >= 1),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 120),
  brand text check (char_length(brand) <= 80),
  basis_amount double precision not null check (basis_amount > 0 and basis_amount < 'Infinity'),
  basis_unit text not null check (basis_unit in ('g','ml','unit')),
  yield_g double precision check (yield_g > 0 and yield_g < 'Infinity'),      -- recipes: cooked pot weight
  servings double precision check (servings > 0 and servings < 'Infinity'),   -- recipes
  catalog_rev integer, created_at timestamptz not null,
  source_note text check (char_length(source_note) <= 2000),  -- catalogue: dataset row, recipe sources, yield and retention notes (X-10)
  -- BEGIN GENERATED nutrient columns: food_revisions (npm run db:checks from NUTRIENTS)
  energy_j double precision check (energy_j >= 0 and energy_j < 'Infinity'),
  protein_g double precision check (protein_g >= 0 and protein_g < 'Infinity'),
  fat_g double precision check (fat_g >= 0 and fat_g < 'Infinity'),
  saturated_fat_g double precision check (saturated_fat_g >= 0 and saturated_fat_g < 'Infinity'),
  monounsaturated_fat_g double precision check (monounsaturated_fat_g >= 0 and monounsaturated_fat_g < 'Infinity'),
  polyunsaturated_fat_g double precision check (polyunsaturated_fat_g >= 0 and polyunsaturated_fat_g < 'Infinity'),
  trans_fat_g double precision check (trans_fat_g >= 0 and trans_fat_g < 'Infinity'),
  cholesterol_mg double precision check (cholesterol_mg >= 0 and cholesterol_mg < 'Infinity'),
  carbohydrate_g double precision check (carbohydrate_g >= 0 and carbohydrate_g < 'Infinity'),
  sugars_g double precision check (sugars_g >= 0 and sugars_g < 'Infinity'),
  added_sugars_g double precision check (added_sugars_g >= 0 and added_sugars_g < 'Infinity'),
  fibre_g double precision check (fibre_g >= 0 and fibre_g < 'Infinity'),
  alcohol_g double precision check (alcohol_g >= 0 and alcohol_g < 'Infinity'),
  water_g double precision check (water_g >= 0 and water_g < 'Infinity'),
  sodium_mg double precision check (sodium_mg >= 0 and sodium_mg < 'Infinity'),
  potassium_mg double precision check (potassium_mg >= 0 and potassium_mg < 'Infinity'),
  calcium_mg double precision check (calcium_mg >= 0 and calcium_mg < 'Infinity'),
  iron_mg double precision check (iron_mg >= 0 and iron_mg < 'Infinity'),
  magnesium_mg double precision check (magnesium_mg >= 0 and magnesium_mg < 'Infinity'),
  phosphorus_mg double precision check (phosphorus_mg >= 0 and phosphorus_mg < 'Infinity'),
  zinc_mg double precision check (zinc_mg >= 0 and zinc_mg < 'Infinity'),
  copper_mg double precision check (copper_mg >= 0 and copper_mg < 'Infinity'),
  manganese_mg double precision check (manganese_mg >= 0 and manganese_mg < 'Infinity'),
  selenium_ug double precision check (selenium_ug >= 0 and selenium_ug < 'Infinity'),
  iodine_ug double precision check (iodine_ug >= 0 and iodine_ug < 'Infinity'),
  vitamin_a_ug double precision check (vitamin_a_ug >= 0 and vitamin_a_ug < 'Infinity'),
  vitamin_c_mg double precision check (vitamin_c_mg >= 0 and vitamin_c_mg < 'Infinity'),
  vitamin_d_ug double precision check (vitamin_d_ug >= 0 and vitamin_d_ug < 'Infinity'),
  vitamin_e_mg double precision check (vitamin_e_mg >= 0 and vitamin_e_mg < 'Infinity'),
  vitamin_k_ug double precision check (vitamin_k_ug >= 0 and vitamin_k_ug < 'Infinity'),
  thiamin_mg double precision check (thiamin_mg >= 0 and thiamin_mg < 'Infinity'),
  riboflavin_mg double precision check (riboflavin_mg >= 0 and riboflavin_mg < 'Infinity'),
  niacin_mg double precision check (niacin_mg >= 0 and niacin_mg < 'Infinity'),
  pantothenic_acid_mg double precision check (pantothenic_acid_mg >= 0 and pantothenic_acid_mg < 'Infinity'),
  vitamin_b6_mg double precision check (vitamin_b6_mg >= 0 and vitamin_b6_mg < 'Infinity'),
  biotin_ug double precision check (biotin_ug >= 0 and biotin_ug < 'Infinity'),
  folate_ug double precision check (folate_ug >= 0 and folate_ug < 'Infinity'),
  vitamin_b12_ug double precision check (vitamin_b12_ug >= 0 and vitamin_b12_ug < 'Infinity'),
  choline_mg double precision check (choline_mg >= 0 and choline_mg < 'Infinity'),
  omega3_g double precision check (omega3_g >= 0 and omega3_g < 'Infinity'),
  omega6_g double precision check (omega6_g >= 0 and omega6_g < 'Infinity'),
  caffeine_mg double precision check (caffeine_mg >= 0 and caffeine_mg < 'Infinity'),
  -- END GENERATED nutrient columns: food_revisions
  seq bigint not null default 0,
  primary key (owner_id, food_id, revision),
  foreign key (owner_id, food_id) references app.foods on delete cascade);
create index food_revisions_fts on app.food_revisions using gin (to_tsvector('simple', name || ' ' || coalesce(brand, ''))) where catalog_rev is not null;
create index food_revisions_trgm on app.food_revisions using gin (name extensions.gin_trgm_ops) where catalog_rev is not null;
alter table app.foods add foreign key (owner_id, id, current_revision) references app.food_revisions (owner_id, food_id, revision) deferrable initially deferred;

create table app.recipe_ingredients (                         -- part of one recipe revision, frozen by reference
  owner_id uuid not null, food_id text not null, revision integer not null,
  position smallint not null check (position between 0 and 199),
  ingredient_food_id text not null,
  ingredient_owner_id uuid generated always as (case when ingredient_food_id like 'f-%' then '00000000-0000-0000-0000-0000000000ca'::uuid else owner_id end) stored,
  ingredient_revision integer not null,
  amount double precision not null check (amount > 0 and amount < 'Infinity'),   -- in the ingredient's basis unit
  seq bigint not null default 0,
  primary key (owner_id, food_id, revision, position),
  foreign key (owner_id, food_id, revision) references app.food_revisions on delete cascade,
  foreign key (ingredient_owner_id, ingredient_food_id, ingredient_revision) references app.food_revisions (owner_id, food_id, revision),
  check (ingredient_food_id <> food_id));
create index recipe_ingredients_ingredient on app.recipe_ingredients (ingredient_owner_id, ingredient_food_id, ingredient_revision);

create table app.food_portions (                              -- household measures of a food ("1 katori", "half plate")
  owner_id uuid not null, food_id text not null, id uuid not null,
  measure_id text references app.household_measures,
  label text not null check (char_length(label) between 1 and 40),
  basis_amount double precision not null check (basis_amount > 0 and basis_amount < 'Infinity'),  -- basis units per portion
  position smallint not null,
  seq bigint not null default 0,
  primary key (owner_id, food_id, id),
  foreign key (owner_id, food_id) references app.foods on delete cascade);
create table app.food_aliases (                               -- catalogue only (Hindi, Hinglish, spellings)
  owner_id uuid not null default '00000000-0000-0000-0000-0000000000ca' check (owner_id = '00000000-0000-0000-0000-0000000000ca'),
  food_id text not null, alias text not null check (char_length(alias) between 1 and 120),
  lang text not null check (lang in ('en','hi','hinglish')),
  primary key (owner_id, food_id, alias),
  foreign key (owner_id, food_id) references app.foods on delete cascade);
create index food_aliases_trgm on app.food_aliases using gin (alias extensions.gin_trgm_ops);

create table app.food_search_vectors (                        -- catalogue only: meaning search on the phone (lifestyle 2.5, ADR 0027); shipped in food releases
  owner_id uuid not null default '00000000-0000-0000-0000-0000000000ca' check (owner_id = '00000000-0000-0000-0000-0000000000ca'),
  food_id text not null, model text not null, text_hash text not null, scale real not null, data bytea not null,
  primary key (owner_id, food_id),
  foreign key (owner_id, food_id) references app.foods on delete cascade);

create table app.saved_meals (                                -- root (D-1)
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  archived_at timestamptz,
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id));
create table app.saved_meal_items (
  owner_id uuid not null, saved_meal_id uuid not null, position smallint not null check (position between 0 and 99),
  food_id text not null,
  food_owner_id uuid generated always as (case when food_id like 'f-%' then '00000000-0000-0000-0000-0000000000ca'::uuid else owner_id end) stored,
  quantity double precision not null check (quantity > 0 and quantity < 'Infinity'),
  portion_label text check (char_length(portion_label) between 1 and 40),
  portion_basis_amount double precision check (portion_basis_amount > 0 and portion_basis_amount < 'Infinity'),
  seq bigint not null default 0,
  primary key (owner_id, saved_meal_id, position),
  foreign key (owner_id, saved_meal_id) references app.saved_meals on delete cascade,
  foreign key (food_owner_id, food_id) references app.foods (owner_id, id),
  check ((portion_label is null) = (portion_basis_amount is null)));
create index saved_meal_items_food on app.saved_meal_items (food_owner_id, food_id);

create table app.daily_stacks (                               -- root (D-11)
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  auto_log boolean not null default false,
  meal_slot_id uuid not null, local_time time,
  archived_at timestamptz,
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  foreign key (owner_id, meal_slot_id) references app.meal_slots (owner_id, id));
create index daily_stacks_slot on app.daily_stacks (owner_id, meal_slot_id);
create table app.daily_stack_items (
  owner_id uuid not null, stack_id uuid not null, position smallint not null check (position between 0 and 99),
  food_id text not null,
  food_owner_id uuid generated always as (case when food_id like 'f-%' then '00000000-0000-0000-0000-0000000000ca'::uuid else owner_id end) stored,
  quantity double precision not null check (quantity > 0 and quantity < 'Infinity'),
  portion_label text check (char_length(portion_label) between 1 and 40),
  portion_basis_amount double precision check (portion_basis_amount > 0 and portion_basis_amount < 'Infinity'),
  seq bigint not null default 0,
  primary key (owner_id, stack_id, position),
  foreign key (owner_id, stack_id) references app.daily_stacks on delete cascade,
  foreign key (food_owner_id, food_id) references app.foods (owner_id, id),
  check ((portion_label is null) = (portion_basis_amount is null)));
create index daily_stack_items_food on app.daily_stack_items (food_owner_id, food_id);

create table app.food_entries (                               -- root; one logged item (D-1, D-10, D-11)
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,  -- auto-stack ids: uuidv5(stack, day, position)
  at timestamptz not null, utc_offset_min smallint not null check (utc_offset_min between -840 and 840),
  day date generated always as (((at at time zone 'UTC') + utc_offset_min * interval '1 minute')::date) stored,
  meal_slot_id uuid not null,
  food_id text,                                               -- null = quick add (values in food_entry_quick_values)
  food_owner_id uuid generated always as (case when food_id like 'f-%' then '00000000-0000-0000-0000-0000000000ca'::uuid else owner_id end) stored,
  food_revision integer,
  quantity double precision not null check (quantity > 0 and quantity < 'Infinity'),
  portion_label text check (char_length(portion_label) between 1 and 40),        -- snapshot of the portion used
  portion_basis_amount double precision check (portion_basis_amount > 0 and portion_basis_amount < 'Infinity'),
  quick_label text check (char_length(quick_label) between 1 and 80),            -- quick add's label (D-1)
  origin_id text not null references app.entry_origins,
  stack_id uuid, saved_meal_id uuid,
  note text not null default '' check (char_length(note) <= 500),
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  foreign key (owner_id, meal_slot_id) references app.meal_slots (owner_id, id),
  foreign key (food_owner_id, food_id, food_revision) references app.food_revisions (owner_id, food_id, revision),
  foreign key (owner_id, stack_id) references app.daily_stacks (owner_id, id) on delete set null (stack_id),
  foreign key (owner_id, saved_meal_id) references app.saved_meals (owner_id, id) on delete set null (saved_meal_id),
  check ((food_id is null) = (food_revision is null)),
  check ((portion_label is null) = (portion_basis_amount is null)),
  check ((food_id is null) = (origin_id = 'quick')),
  check (food_id is null or quick_label is null));
create index food_entries_day on app.food_entries (owner_id, day, at);
create index food_entries_at on app.food_entries (owner_id, at);
create index food_entries_food on app.food_entries (food_owner_id, food_id, food_revision);
create index food_entries_recent on app.food_entries (owner_id, food_id, at desc) where food_id is not null;
create index food_entries_slot on app.food_entries (owner_id, meal_slot_id, day);
create index food_entries_stack on app.food_entries (owner_id, stack_id) where stack_id is not null;
create index food_entries_saved_meal on app.food_entries (owner_id, saved_meal_id) where saved_meal_id is not null;

create table app.food_entry_quick_values (                    -- quick add's own values: basis 1 unit, amount = quantity
  owner_id uuid not null, entry_id uuid not null,
  -- BEGIN GENERATED nutrient columns: food_entry_quick_values (npm run db:checks from NUTRIENTS)
  energy_j double precision check (energy_j >= 0 and energy_j < 'Infinity'),
  protein_g double precision check (protein_g >= 0 and protein_g < 'Infinity'),
  fat_g double precision check (fat_g >= 0 and fat_g < 'Infinity'),
  saturated_fat_g double precision check (saturated_fat_g >= 0 and saturated_fat_g < 'Infinity'),
  monounsaturated_fat_g double precision check (monounsaturated_fat_g >= 0 and monounsaturated_fat_g < 'Infinity'),
  polyunsaturated_fat_g double precision check (polyunsaturated_fat_g >= 0 and polyunsaturated_fat_g < 'Infinity'),
  trans_fat_g double precision check (trans_fat_g >= 0 and trans_fat_g < 'Infinity'),
  cholesterol_mg double precision check (cholesterol_mg >= 0 and cholesterol_mg < 'Infinity'),
  carbohydrate_g double precision check (carbohydrate_g >= 0 and carbohydrate_g < 'Infinity'),
  sugars_g double precision check (sugars_g >= 0 and sugars_g < 'Infinity'),
  added_sugars_g double precision check (added_sugars_g >= 0 and added_sugars_g < 'Infinity'),
  fibre_g double precision check (fibre_g >= 0 and fibre_g < 'Infinity'),
  alcohol_g double precision check (alcohol_g >= 0 and alcohol_g < 'Infinity'),
  water_g double precision check (water_g >= 0 and water_g < 'Infinity'),
  sodium_mg double precision check (sodium_mg >= 0 and sodium_mg < 'Infinity'),
  potassium_mg double precision check (potassium_mg >= 0 and potassium_mg < 'Infinity'),
  calcium_mg double precision check (calcium_mg >= 0 and calcium_mg < 'Infinity'),
  iron_mg double precision check (iron_mg >= 0 and iron_mg < 'Infinity'),
  magnesium_mg double precision check (magnesium_mg >= 0 and magnesium_mg < 'Infinity'),
  phosphorus_mg double precision check (phosphorus_mg >= 0 and phosphorus_mg < 'Infinity'),
  zinc_mg double precision check (zinc_mg >= 0 and zinc_mg < 'Infinity'),
  copper_mg double precision check (copper_mg >= 0 and copper_mg < 'Infinity'),
  manganese_mg double precision check (manganese_mg >= 0 and manganese_mg < 'Infinity'),
  selenium_ug double precision check (selenium_ug >= 0 and selenium_ug < 'Infinity'),
  iodine_ug double precision check (iodine_ug >= 0 and iodine_ug < 'Infinity'),
  vitamin_a_ug double precision check (vitamin_a_ug >= 0 and vitamin_a_ug < 'Infinity'),
  vitamin_c_mg double precision check (vitamin_c_mg >= 0 and vitamin_c_mg < 'Infinity'),
  vitamin_d_ug double precision check (vitamin_d_ug >= 0 and vitamin_d_ug < 'Infinity'),
  vitamin_e_mg double precision check (vitamin_e_mg >= 0 and vitamin_e_mg < 'Infinity'),
  vitamin_k_ug double precision check (vitamin_k_ug >= 0 and vitamin_k_ug < 'Infinity'),
  thiamin_mg double precision check (thiamin_mg >= 0 and thiamin_mg < 'Infinity'),
  riboflavin_mg double precision check (riboflavin_mg >= 0 and riboflavin_mg < 'Infinity'),
  niacin_mg double precision check (niacin_mg >= 0 and niacin_mg < 'Infinity'),
  pantothenic_acid_mg double precision check (pantothenic_acid_mg >= 0 and pantothenic_acid_mg < 'Infinity'),
  vitamin_b6_mg double precision check (vitamin_b6_mg >= 0 and vitamin_b6_mg < 'Infinity'),
  biotin_ug double precision check (biotin_ug >= 0 and biotin_ug < 'Infinity'),
  folate_ug double precision check (folate_ug >= 0 and folate_ug < 'Infinity'),
  vitamin_b12_ug double precision check (vitamin_b12_ug >= 0 and vitamin_b12_ug < 'Infinity'),
  choline_mg double precision check (choline_mg >= 0 and choline_mg < 'Infinity'),
  omega3_g double precision check (omega3_g >= 0 and omega3_g < 'Infinity'),
  omega6_g double precision check (omega6_g >= 0 and omega6_g < 'Infinity'),
  caffeine_mg double precision check (caffeine_mg >= 0 and caffeine_mg < 'Infinity'),
  -- END GENERATED nutrient columns: food_entry_quick_values
  seq bigint not null default 0,
  primary key (owner_id, entry_id),
  foreign key (owner_id, entry_id) references app.food_entries on delete cascade,
  check (energy_j is not null));
-- deferred constraint trigger app.check_quick_values: a food_entries row with food_id null has exactly this row, and only those do.

create table app.nutrition_plans (                            -- root (D-6, X-6)
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  effective_from date not null,
  phase text not null check (phase in ('cut','maintain','gain')),
  rate_kg_per_week double precision not null default 0 check (rate_kg_per_week > '-Infinity' and rate_kg_per_week < 'Infinity'),
  status text not null check (status in ('proposed','active')),
  energy_floor_j double precision not null check (energy_floor_j > 0 and energy_floor_j < 'Infinity'),           -- the guardrail's lines at save (lifestyle 2.6)
  loss_line_kg_per_week double precision not null check (loss_line_kg_per_week > 0 and loss_line_kg_per_week < 'Infinity'),
  confirmed_at timestamptz,                                   -- app actor only (column writers)
  confirmed_energy_floor_j double precision, confirmed_loss_kg_per_week double precision,
  proposed_by text check (char_length(proposed_by) <= 80),    -- agent name when an agent proposed it
  created_at timestamptz not null,
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  check (phase <> 'cut' or rate_kg_per_week < 0),
  check (phase <> 'gain' or rate_kg_per_week > 0),
  check ((confirmed_at is null) = (confirmed_energy_floor_j is null) and (confirmed_at is null) = (confirmed_loss_kg_per_week is null)));
create unique index nutrition_plans_active on app.nutrition_plans (owner_id, effective_from) where status = 'active';
create table app.nutrition_plan_targets (
  owner_id uuid not null, plan_id uuid not null,
  day_kind text not null check (day_kind in ('training','rest','fasting')),
  energy_j double precision not null check (energy_j >= 0 and energy_j < 'Infinity'),
  protein_g double precision not null check (protein_g >= 0 and protein_g < 'Infinity'),
  fat_g double precision not null check (fat_g >= 0 and fat_g < 'Infinity'),
  carbohydrate_g double precision not null check (carbohydrate_g >= 0 and carbohydrate_g < 'Infinity'),
  fibre_g double precision not null check (fibre_g >= 0 and fibre_g < 'Infinity'),
  water_m3 double precision check (water_m3 >= 0 and water_m3 < 'Infinity'),
  seq bigint not null default 0,
  primary key (owner_id, plan_id, day_kind),
  foreign key (owner_id, plan_id) references app.nutrition_plans on delete cascade);
create table app.nutrition_plan_pinned_nutrients (
  owner_id uuid not null, plan_id uuid not null, nutrient_id text not null references app.nutrients,
  seq bigint not null default 0,
  primary key (owner_id, plan_id, nutrient_id),
  foreign key (owner_id, plan_id) references app.nutrition_plans on delete cascade);

create table app.day_statuses (                               -- root; natural key (D-6, D-7, D-12)
  owner_id uuid not null references app.accounts on delete cascade, day date not null,
  kind text not null check (kind in ('training','rest','fasting')),
  complete boolean not null default false,
  utc_offset_min smallint not null check (utc_offset_min between -840 and 840),  -- offset when first written: the day "ends" at day+1 00:00 there
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, day));

create table app.water_entries (                              -- root (D-9)
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  at timestamptz not null, utc_offset_min smallint not null check (utc_offset_min between -840 and 840),
  day date generated always as (((at at time zone 'UTC') + utc_offset_min * interval '1 minute')::date) stored,
  volume_m3 double precision not null check (volume_m3 > 0 and volume_m3 <= 0.005),   -- O6: one entry at most 5 l
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id));
create index water_entries_day on app.water_entries (owner_id, day);

create table app.food_reports (                               -- D-13; server-owned, reviewed by us
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  food_owner_id uuid not null, food_id text not null, revision integer not null,
  nutrient_id text references app.nutrients,
  value_seen double precision, value_expected double precision,
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'open' check (status in ('open','fixed','rejected')),
  created_at timestamptz not null default now(),
  primary key (owner_id, id),
  foreign key (food_owner_id, food_id, revision) references app.food_revisions (owner_id, food_id, revision));
create index food_reports_status on app.food_reports (status, created_at);
create index food_reports_food on app.food_reports (food_owner_id, food_id, revision);
-- ════════════════════════════════════════════════════════════════════════════
-- 11. Body (weigh_ins is in section 3)
-- ════════════════════════════════════════════════════════════════════════════
create table app.body_fat_readings (                          -- root (B-3); method kept, methods disagree
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  at timestamptz not null, utc_offset_min smallint not null check (utc_offset_min between -840 and 840),
  day date generated always as (((at at time zone 'UTC') + utc_offset_min * interval '1 minute')::date) stored,
  fraction double precision not null check (fraction between 0.02 and 0.75),   -- O6: body fat 2-75 %
  method_id text not null references app.body_fat_methods,
  source_id uuid not null, external_id text,
  note text not null default '' check (char_length(note) <= 500),
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  foreign key (owner_id, source_id) references app.data_sources (owner_id, id));
create unique index body_fat_readings_import on app.body_fat_readings (owner_id, source_id, external_id) where external_id is not null;
create index body_fat_readings_at on app.body_fat_readings (owner_id, at desc);
create index body_fat_readings_source on app.body_fat_readings (owner_id, source_id);

create table app.body_composition_readings (                  -- root; imported lean, bone, water mass (kg) and BMR (W)
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  at timestamptz not null, utc_offset_min smallint not null check (utc_offset_min between -840 and 840),
  day date generated always as (((at at time zone 'UTC') + utc_offset_min * interval '1 minute')::date) stored,
  kind_id text not null references app.composition_kinds,
  value double precision not null check (value > 0 and value < 'Infinity'),
  source_id uuid not null, external_id text,
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  foreign key (owner_id, source_id) references app.data_sources (owner_id, id));
create unique index body_composition_import on app.body_composition_readings (owner_id, source_id, external_id) where external_id is not null;
create index body_composition_series on app.body_composition_readings (owner_id, kind_id, at desc);
create index body_composition_source on app.body_composition_readings (owner_id, source_id);

create table app.circumference_readings (                     -- root (B-2)
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  at timestamptz not null, utc_offset_min smallint not null check (utc_offset_min between -840 and 840),
  day date generated always as (((at at time zone 'UTC') + utc_offset_min * interval '1 minute')::date) stored,
  site_id text not null references app.measurement_sites,
  side text not null default 'none' check (side in ('none','left','right')),
  pose text not null default 'none' check (pose in ('none','relaxed','flexed')),
  length_m double precision not null check (length_m > 0 and length_m < 'Infinity'),
  source_id uuid not null,
  note text not null default '' check (char_length(note) <= 500),
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  foreign key (owner_id, source_id) references app.data_sources (owner_id, id));
create index circumference_series on app.circumference_readings (owner_id, site_id, side, pose, at desc);
create index circumference_source on app.circumference_readings (owner_id, source_id);
-- trigger app.check_site_shape: side <> 'none' iff the site is sided; pose <> 'none' iff the site is posed.

create table app.cycle_markers (                              -- root (B-7); agents never read
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  day date not null, flow_id text not null references app.cycle_flows,
  source_id uuid not null, external_id text,
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  foreign key (owner_id, source_id) references app.data_sources (owner_id, id));
create unique index cycle_markers_day on app.cycle_markers (owner_id, day, source_id);
create unique index cycle_markers_import on app.cycle_markers (owner_id, source_id, external_id) where external_id is not null;

create table app.body_photos (                                -- root (B-4); metadata only, bytes in the private bucket
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  at timestamptz not null, utc_offset_min smallint not null check (utc_offset_min between -840 and 840),
  day date generated always as (((at at time zone 'UTC') + utc_offset_min * interval '1 minute')::date) stored,
  pose_id text not null references app.photo_poses,
  storage_path text not null unique,
  width integer not null check (width > 0), height integer not null check (height > 0),
  cipher text not null check (cipher in ('aes-256-gcm')),     -- O-6 (b), owner's answer O8: every photo is encrypted on the phone; no plain path
  key_id text not null check (char_length(key_id) between 1 and 80),  -- which of the user's keys (the lock) encrypted it
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  check (storage_path = owner_id::text || '/' || id::text || '.jpg'));
create index body_photos_day on app.body_photos (owner_id, day);
-- A row is written only after its upload succeeds; deleting a row queues a delete_storage job.
create table app.photo_keys (                                 -- root (O-6 (b)); which key the user's photos are sealed with, set once by the phone that made it
  owner_id uuid primary key references app.accounts on delete cascade,
  key_id text not null check (char_length(key_id) between 1 and 80),
  created_at timestamptz not null,
  seq bigint not null default 0, version bigint not null default 0);

-- ════════════════════════════════════════════════════════════════════════════
-- 12. Sleep and steps
-- ════════════════════════════════════════════════════════════════════════════
create table app.sleep_sessions (                             -- root; a main sleep or a nap
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  start_at timestamptz not null, start_offset_min smallint not null check (start_offset_min between -840 and 840),
  end_at timestamptz not null, end_offset_min smallint not null check (end_offset_min between -840 and 840),
  day date generated always as (((end_at at time zone 'UTC') + end_offset_min * interval '1 minute')::date) stored,  -- waking date
  is_main boolean not null,                                   -- longest of the day unless the user marked one
  main_marked_by_user boolean not null default false,
  in_bed_at timestamptz, out_of_bed_at timestamptz,
  reported_try_sleep_at timestamptz,
  reported_awakenings smallint check (reported_awakenings >= 0),
  reported_awake_s integer check (reported_awake_s >= 0),
  source_id uuid not null, external_id text,
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  foreign key (owner_id, source_id) references app.data_sources (owner_id, id),
  check (end_at > start_at),
  check (out_of_bed_at is null or in_bed_at is null or out_of_bed_at > in_bed_at));
create unique index sleep_sessions_import on app.sleep_sessions (owner_id, source_id, external_id) where external_id is not null;
create unique index sleep_sessions_one_main on app.sleep_sessions (owner_id, day, source_id) where is_main;
create index sleep_sessions_day on app.sleep_sessions (owner_id, day) include (is_main, source_id);
create index sleep_sessions_end on app.sleep_sessions (owner_id, end_at desc);
create index sleep_sessions_source on app.sleep_sessions (owner_id, source_id);

create table app.sleep_segments (                             -- a manual night is one 'asleep' segment
  owner_id uuid not null, session_id uuid not null,
  start_at timestamptz not null, end_at timestamptz not null,
  stage_id text not null references app.sleep_stages,
  seq bigint not null default 0,
  primary key (owner_id, session_id, start_at),
  foreign key (owner_id, session_id) references app.sleep_sessions on delete cascade,
  check (end_at > start_at),
  exclude using gist (owner_id with =, session_id with =, tstzrange(start_at, end_at) with &&) deferrable initially deferred);
-- deferred trigger app.check_segments_in_session: every segment lies within its session's [start_at, end_at].

create table app.sleep_session_vitals (                       -- overnight vitals; absent = not measured
  owner_id uuid not null, session_id uuid not null, vital_id text not null references app.sleep_vitals,
  value double precision not null check (value > '-Infinity' and value < 'Infinity'),
  method text not null check (method in ('computed_from_samples','source_reported')),
  constraint sleep_session_vitals__value__range check (                  -- O6: plausible ranges per vital
        (vital_id <> 'min_hr_5m' or value between 20 and 250)              -- bpm
    and (vital_id <> 'hrv_rmssd' or value between 1 and 500)               -- ms
    and (vital_id <> 'respiratory_rate' or value between 4 and 60)         -- breaths a minute
    and (not (vital_id in ('spo2_avg', 'spo2_min')) or value between 0.5 and 1)),
  seq bigint not null default 0,
  primary key (owner_id, session_id, vital_id),
  foreign key (owner_id, session_id) references app.sleep_sessions on delete cascade);

create table app.sleep_session_tags (                         -- user's tags and removals; automatic tags are derived, never stored
  owner_id uuid not null, session_id uuid not null, tag_id text not null references app.sleep_tags,
  state text not null check (state in ('added','removed')),   -- 'removed' only for an automatic tag the user took off
  seq bigint not null default 0,
  primary key (owner_id, session_id, tag_id),
  foreign key (owner_id, session_id) references app.sleep_sessions on delete cascade);

create table app.sleep_checkins (                             -- root; natural key: one per morning (S-1)
  owner_id uuid not null references app.accounts on delete cascade, day date not null,
  at timestamptz not null, utc_offset_min smallint not null check (utc_offset_min between -840 and 840),
  rested smallint not null check (rested between 1 and 5),
  quality smallint not null check (quality between 1 and 5),
  note text not null default '' check (char_length(note) <= 500),
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, day),
  check (day = ((at at time zone 'UTC') + utc_offset_min * interval '1 minute')::date));
create table app.sleep_checkin_tags (
  owner_id uuid not null, day date not null, tag_id text not null references app.sleep_tags,
  seq bigint not null default 0,
  primary key (owner_id, day, tag_id),
  foreign key (owner_id, day) references app.sleep_checkins on delete cascade);

create table app.step_counts (                                -- root (X-12); imported
  owner_id uuid not null references app.accounts on delete cascade, day date not null, source_id uuid not null,
  steps integer not null check (steps between 0 and 200000),   -- O6: a day's steps
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, day, source_id),
  foreign key (owner_id, source_id) references app.data_sources (owner_id, id));
create index step_counts_source on app.step_counts (owner_id, source_id);
-- ════════════════════════════════════════════════════════════════════════════
-- 13. Sync infrastructure: registry, counters, clients, change log, jobs
-- ════════════════════════════════════════════════════════════════════════════
create table sync.tables (                                    -- one row per owned table; GENERATED from packages/shared/src/db/registry.ts
  name text primary key,                                      -- table name in schema app
  rank smallint not null unique,                              -- FK-topological order (apply, snapshot, undo, export)
  root text references sync.tables,                           -- null for a root
  root_fk text,                                               -- column in this table holding the root's id (null: root keyed by owner only)
  root_key text,                                              -- the root's id column
  root_key_type text check (root_key_type in ('uuid','text','date')),
  key_cols text[] not null,                                   -- primary key, owner_id first
  read_class text not null check (read_class in ('training','health','private')),
  write_scope text,                                           -- an app.agent_scopes id (parity-tested; lookups are seeded after migrations); null: no agent writes it
  delete_mode text not null check (delete_mode in ('hard','archive','never')),
  holds_catalogue boolean not null default false);            -- also holds catalogue-account rows (exercises, foods and their children)

create table sync.column_writers (                            -- columns only some actor kinds may set (registry `writers`)
  table_name text not null references sync.tables, column_name text not null,
  actor_kind text not null check (actor_kind in ('app','agent','system')),
  primary key (table_name, column_name, actor_kind));

create table sync.state (                                     -- per-owner change counter (ADR 0030 mechanism)
  owner_id uuid primary key references app.accounts on delete cascade,
  seq bigint not null default 0,
  min_seq bigint not null default 0);                         -- the log is complete above this; a cursor below it gets a snapshot

create table sync.clients (                                   -- one per local database (a reinstall or reset makes a new one)
  id uuid primary key,
  owner_id uuid not null references app.accounts on delete cascade,
  device_id uuid not null,
  last_mutation_id bigint not null default 0,                 -- highest mutation processed (committed or rejected)
  protocol integer not null,
  created_at timestamptz not null default now(), last_push_at timestamptz, last_pull_at timestamptz,
  foreign key (owner_id, device_id) references app.devices (owner_id, id) on delete cascade);
create index clients_owner on sync.clients (owner_id);
create index clients_device on sync.clients (owner_id, device_id);

create table sync.change_sets (                               -- one per command run (committed or rejected): idempotency, audit, undo
  owner_id uuid not null references app.accounts on delete cascade,
  id uuid not null,                                           -- the change id: device-made for app commands, API-made for agents
  seq bigint,                                                 -- owner change number; null when rejected or when it wrote nothing
  status text not null check (status in ('committed','rejected')),
  actor_kind text not null check (actor_kind in ('app','agent','system')),
  actor_id text not null,                                     -- sync client id | OAuth client id | job name
  actor_name text not null,                                   -- "Claude", shown as "Claude edited"
  client_id uuid references sync.clients on delete set null,
  client_mutation_id bigint,
  device_id uuid,
  command text not null,
  input jsonb not null,                                       -- the message as received (ids filled): a log, not storage
  output jsonb, notices jsonb not null default '[]', error jsonb,
  idempotency_key text,
  read_class text not null check (read_class in ('training','health','private')),  -- the most private of: the command's area (runner) and every row it wrote (sync.log); RLS hides input, output and notices with it
  group_id uuid,                                              -- several app commands that are one user action (an editor save)
  base_seq bigint,                                            -- app: the pull cursor the command was made against (conflict notices)
  undoes_id uuid, undone_by_id uuid,
  issued_at timestamptz not null,                             -- client time for app commands (≤ server now + 5 min), server time for agents
  committed_at timestamptz not null default clock_timestamp(),
  keep_until timestamptz not null,                            -- set by sync.keep_change_set: app committed_at + 90 days, agents and system + 2 years (O1)
  primary key (owner_id, id),
  check ((status = 'rejected') = (error is not null)),
  check ((actor_kind = 'app') = (client_mutation_id is not null)),
  foreign key (owner_id, undoes_id) references sync.change_sets (owner_id, id) on delete set null (undoes_id));
create unique index change_sets_idempotency on sync.change_sets (owner_id, actor_kind, actor_id, idempotency_key) where idempotency_key is not null;
create unique index change_sets_client_order on sync.change_sets (client_id, client_mutation_id) where client_id is not null;
create index change_sets_seq on sync.change_sets (owner_id, seq) where seq is not null;
create index change_sets_actor on sync.change_sets (owner_id, actor_kind, actor_id, committed_at desc);
create index change_sets_recent on sync.change_sets (owner_id, committed_at desc, id desc);
create index change_sets_group on sync.change_sets (owner_id, group_id) where group_id is not null;
create index change_sets_keep on sync.change_sets (keep_until);
-- How long a change set is kept (owner's answer O1), the one place it is written: the app's 90 days
-- (its undo), agents' and the system's 2 years (audit and undo). Undo and list_changes reach this far.
create function sync.keep_change_set() returns trigger language plpgsql set search_path = '' as $$
begin
  new.keep_until := new.committed_at + case new.actor_kind when 'app' then interval '90 days' else interval '2 years' end;
  return new;
end $$;
create trigger a_keep before insert on sync.change_sets for each row execute function sync.keep_change_set();

create table sync.change_rows (                               -- every row written: pull stream, audit images, undo source
  owner_id uuid not null,
  seq bigint not null,
  ord integer not null,
  change_set_id uuid not null,
  tbl text not null,
  row_key jsonb not null,                                     -- {"owner_id":…,"id":…} or the composite key
  op text not null check (op in ('i','u','d')),
  cols text[],                                                -- changed columns (update), without seq
  system_only boolean not null default false,                 -- only `version` changed (root bump): pulled, ignored by undo checks
  before jsonb, after jsonb,                                  -- row images; JSON here is history, never business state
  read_class text not null check (read_class in ('training','health','private')),
  primary key (owner_id, seq, ord),
  foreign key (owner_id, change_set_id) references sync.change_sets (owner_id, id) on delete cascade,
  check ((op = 'i') = (before is null)), check ((op = 'd') = (after is null)));
create index change_rows_row on sync.change_rows (owner_id, tbl, row_key, seq);          -- undo precondition, conflict notices
create index change_rows_set on sync.change_rows (owner_id, change_set_id);

create table private.jobs (                                   -- transactional outbox for server effects
  id uuid primary key default gen_random_uuid(),
  owner_id uuid,                                              -- no FK on purpose: storage deletes must outlive the account
  kind text not null check (kind in ('notify','push','delete_storage','friend_record','catalog_report')),
  payload jsonb not null,
  run_after timestamptz not null default now(),
  attempts smallint not null default 0, done_at timestamptz, last_error text,
  dead_at timestamptz,                                        -- failed its last allowed attempt (private.finish_job): kept with last_error for a person
  check (done_at is null or dead_at is null));
create index jobs_due on private.jobs (run_after) where done_at is null and dead_at is null;

-- ════════════════════════════════════════════════════════════════════════════
-- 14. Generic functions
-- ════════════════════════════════════════════════════════════════════════════
-- Session facts set by sync.begin for one transaction (transaction-local settings).
create function sync.uid() returns uuid language sql stable set search_path = '' as $$
  select nullif(current_setting('swole.uid', true), '')::uuid $$;
create function sync.actor_kind() returns text language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('swole.actor_kind', true), ''), 'none') $$;
create function sync.may_read(cls text) returns boolean language sql stable set search_path = '' as $$
  select case
    when sync.actor_kind() in ('app','system') then true
    when sync.actor_kind() = 'agent' then cls <> 'private'
         and (cls = 'training' or (cls = 'health' and 'read:health' = any (string_to_array(current_setting('swole.scopes', true), ','))))
    else false end $$;
create function sync.may_write(scope text) returns boolean language sql stable set search_path = '' as $$
  select case
    when sync.actor_kind() in ('app','system') then true
    when sync.actor_kind() = 'agent' then scope is not null and scope = any (string_to_array(current_setting('swole.scopes', true), ','))
    else false end $$;

-- Opens a unit of work for one owner. A writing transaction locks the owner's counter row first,
-- so one owner's writers run one at a time (lock order: counter, then rows). The number itself is
-- taken lazily by the first stamped row.
create function sync.begin(p_owner uuid, p_actor_kind text, p_actor_id text, p_actor_name text, p_scopes text,
                           p_change_set uuid, p_client_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('swole.uid', p_owner::text, true);
  perform set_config('swole.actor_kind', p_actor_kind, true);
  perform set_config('swole.actor_id', p_actor_id, true);
  perform set_config('swole.actor_name', p_actor_name, true);
  perform set_config('swole.scopes', coalesce(p_scopes, ''), true);
  perform set_config('swole.client_id', coalesce(p_client_id::text, ''), true);
  if p_change_set is not null then
    insert into sync.state (owner_id) values (p_owner) on conflict do nothing;
    perform 1 from sync.state where owner_id = p_owner for update;
    perform set_config('swole.change_set', p_change_set::text, true);
  end if;
end $$;
revoke execute on function sync.begin(uuid, text, text, text, text, uuid, uuid) from public;
grant execute on function sync.begin(uuid, text, text, text, text, uuid, uuid) to swole_api;

create function app.live_signal(uid uuid, event text, payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(payload, event, 'user:' || uid::text, true);
exception when others then
  raise warning 'live_signal % for %: %', event, uid, sqlerrm;            -- a signal is a hint; never fail the write
end $$;
revoke execute on function app.live_signal(uuid, text, jsonb) from public;

-- The transaction's change number for this owner: taken (and signalled) on the first call, then reused.
create function sync.next_seq(o uuid) returns bigint language plpgsql security definer set search_path = '' as $$
declare k text := 'swole.seq_' || replace(o::text, '-', ''); cur text := current_setting(k, true); s bigint;
begin
  if cur is not null and cur <> '' then return cur::bigint; end if;
  update sync.state set seq = seq + 1 where owner_id = o returning seq into s;
  if s is null then raise exception 'sync.begin was not called for %', o using errcode = 'insufficient_privilege'; end if;
  perform set_config(k, s::text, true);
  update sync.change_sets set seq = s where owner_id = o and id = nullif(current_setting('swole.change_set', true), '')::uuid;
  perform app.live_signal(o, 'sync', jsonb_build_object('seq', s, 'clientId', nullif(current_setting('swole.client_id', true), '')));
  return s;
end $$;

create function sync.next_ord() returns integer language plpgsql set search_path = '' as $$
declare n integer := coalesce(nullif(current_setting('swole.ord', true), ''), '0')::integer + 1;
begin perform set_config('swole.ord', n::text, true); return n; end $$;

-- BEFORE INSERT OR UPDATE on every owned table (name zz_ so it runs after every other BEFORE trigger).
-- tg_argv[0]: 'root' | 'child'; tg_argv[1]: the key predicate (`t.owner_id = $1.owner_id and …`);
-- tg_argv[2:]: the table's stored generated columns, which are still null in NEW during a BEFORE trigger
-- and so are left out of the no-op comparison (not in the build spec: without it every update of a table
-- with a generated column looked like a change).
-- An insert of a key that already exists takes no change number and sends no signal: ON CONFLICT skips
-- it (or the insert fails). Without the probe `insert … on conflict do nothing` bumped the counter and
-- signalled the phones though nothing was logged (stage 1's known issue, ADR 0047).
-- Catalogue-account rows are written only by seeds and are not change-logged.
create function sync.stamp() returns trigger language plpgsql security definer set search_path = '' as $$
declare dup boolean;
begin
  if current_setting('swole.purging', true) = 'on' then return new; end if;
  if new.owner_id = '00000000-0000-0000-0000-0000000000ca' then
    if sync.actor_kind() <> 'none' then raise exception 'catalogue rows are written by seeds only' using errcode = 'insufficient_privilege'; end if;
    return new;
  end if;
  if coalesce(current_setting('swole.change_set', true), '') = '' then
    raise exception 'write outside a command' using errcode = 'insufficient_privilege';   -- the single write path is structural
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(old) - 'seq' - tg_argv[2:]) = (to_jsonb(new) - 'seq' - tg_argv[2:]) then return null; end if;  -- no-op: nothing written, nothing logged
  if tg_op = 'INSERT' then
    execute format('select exists (select 1 from app.%I t where %s)', tg_table_name, tg_argv[1]) into dup using new;
    if dup then return new; end if;
  end if;
  new.seq := sync.next_seq(new.owner_id);
  if tg_argv[0] = 'root' then new.version := new.seq; end if;
  return new;
end $$;

-- AFTER INSERT OR UPDATE OR DELETE: logs the stored row (so a skipped ON CONFLICT row logs nothing).
-- tg_argv: [read_class, key col 1, key col 2, …]
create function sync.log() returns trigger language plpgsql security definer set search_path = '' as $$
declare o uuid; oj jsonb; nj jsonb; cols text[]; k jsonb := '{}'; i integer; src jsonb;
begin
  if current_setting('swole.purging', true) = 'on' then return null; end if;
  o := case when tg_op = 'DELETE' then old.owner_id else new.owner_id end;
  if o = '00000000-0000-0000-0000-0000000000ca' then return null; end if;
  if coalesce(current_setting('swole.change_set', true), '') = '' then
    raise exception 'write outside a command' using errcode = 'insufficient_privilege';
  end if;
  if tg_op <> 'INSERT' then oj := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then nj := to_jsonb(new); end if;
  if tg_op = 'UPDATE' then
    select array_agg(key order by key) into cols from jsonb_object_keys(nj) key
     where key <> 'seq' and nj -> key is distinct from oj -> key;
  end if;
  src := coalesce(nj, oj);
  for i in 2 .. tg_nargs loop k := k || jsonb_build_object(tg_argv[i - 1], src -> tg_argv[i - 1]); end loop;
  insert into sync.change_rows (owner_id, seq, ord, change_set_id, tbl, row_key, op, cols, system_only, before, after, read_class)
  values (o, sync.next_seq(o), sync.next_ord(), current_setting('swole.change_set')::uuid, tg_table_name, k,
          lower(left(tg_op, 1)), cols, coalesce(cols = array['version'], false), oj, nj, tg_argv[0]);
  -- A change set is as private as the most private row it wrote (its input and output carry those values).
  if tg_argv[0] <> 'training' then
    update sync.change_sets set read_class = tg_argv[0]
    where owner_id = o and id = current_setting('swole.change_set')::uuid
      and (read_class = 'training' or (read_class = 'health' and tg_argv[0] = 'private'));
  end if;
  return null;
end $$;

-- AFTER INSERT OR UPDATE OR DELETE on child tables: root.version := this transaction's seq.
-- tg_argv: [root table, root_fk column in this table or '', root key column, root key type]
create function sync.bump_root() returns trigger language plpgsql security definer set search_path = '' as $$
declare o uuid; src jsonb; s bigint;
begin
  if current_setting('swole.purging', true) = 'on' then return null; end if;
  src := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  o := (src ->> 'owner_id')::uuid;
  if o = '00000000-0000-0000-0000-0000000000ca' then return null; end if;
  s := sync.next_seq(o);
  if tg_argv[1] = '' then
    execute format('update app.%I set version = $1 where owner_id = $2 and version <> $1', tg_argv[0]) using s, o;
  else
    execute format('update app.%I set version = $1 where owner_id = $2 and %I = ($3)::%s and version <> $1',
                   tg_argv[0], tg_argv[2], tg_argv[3]) using s, o, src ->> tg_argv[1];
  end if;
  return null;
end $$;

-- BEFORE INSERT OR UPDATE where sync.column_writers lists columns of the table.
create function sync.guard_columns() returns trigger language plpgsql security definer set search_path = '' as $$
declare c record; nj jsonb := to_jsonb(new); oj jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}' end;
begin
  if current_setting('swole.purging', true) = 'on' then return new; end if;
  for c in select column_name from sync.column_writers where table_name = tg_table_name group by column_name loop
    if (nj -> c.column_name) is distinct from (oj -> c.column_name) and (tg_op = 'UPDATE' or nj -> c.column_name <> 'null'::jsonb)
       and not exists (select 1 from sync.column_writers w where w.table_name = tg_table_name and w.column_name = c.column_name and w.actor_kind = sync.actor_kind()) then
      raise exception '%.% may not be set by %', tg_table_name, c.column_name, sync.actor_kind() using errcode = 'insufficient_privilege';
    end if;
  end loop;
  return new;
end $$;

-- Attaches triggers, RLS and grants to one registered table. Called once per table in the baseline.
create function sync.register(t text) returns void language plpgsql set search_path = '' as $$
declare r sync.tables; read_expr text; args text; gen text; keyp text;
begin
  select * into strict r from sync.tables where name = t;
  select string_agg(format('t.%I = $1.%I', c, c), ' and ') into keyp from unnest(r.key_cols) c;
  args := quote_literal(r.read_class) || ',' || (select string_agg(quote_literal(c), ',') from unnest(r.key_cols) c);
  select coalesce(string_agg(',' || quote_literal(attname), '' order by attnum), '') into gen
    from pg_attribute where attrelid = format('app.%I', t)::regclass and attgenerated = 's' and not attisdropped;
  execute format('create trigger zz_sync_stamp before insert or update on app.%I for each row execute function sync.stamp(%L, %L%s)',
                 t, case when r.root is null then 'root' else 'child' end, keyp, gen);
  execute format('create trigger zz_sync_log after insert or update or delete on app.%I for each row execute function sync.log(%s)', t, args);
  if r.root is not null then
    execute format('create trigger zy_sync_bump after insert or update or delete on app.%I for each row execute function sync.bump_root(%L, %L, %L, %L)',
                   t, r.root, coalesce(r.root_fk, ''), coalesce(r.root_key, ''), coalesce(r.root_key_type, 'uuid'));
  end if;
  if exists (select 1 from sync.column_writers where table_name = t) then
    execute format('create trigger a_sync_guard_columns before insert or update on app.%I for each row execute function sync.guard_columns()', t);
  end if;
  read_expr := format('(owner_id = (select sync.uid()) and (select sync.may_read(%L)))', r.read_class);
  if r.holds_catalogue then read_expr := read_expr || ' or owner_id = ''00000000-0000-0000-0000-0000000000ca''::uuid'; end if;
  execute format('alter table app.%I enable row level security', t);
  execute format('create policy own_read on app.%I for select to swole_api using (%s)', t, read_expr);
  execute format('create policy own_insert on app.%I for insert to swole_api with check (owner_id = (select sync.uid()) and (select sync.may_write(%L)))', t, r.write_scope);
  execute format('create policy own_update on app.%I for update to swole_api using (owner_id = (select sync.uid())) with check (owner_id = (select sync.uid()) and (select sync.may_write(%L)))', t, r.write_scope);
  execute format('create policy own_delete on app.%I for delete to swole_api using (owner_id = (select sync.uid()) and (select sync.may_write(%L)))', t, r.write_scope);
  execute format('grant select, insert, update, delete on app.%I to swole_api', t);
end $$;
-- ════════════════════════════════════════════════════════════════════════════
-- 15. Domain triggers (each named; each maps to one invalid detail.path in the runner)
-- ════════════════════════════════════════════════════════════════════════════
create function app.profiles_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.username is not null and new.username is distinct from old.username then
    raise exception 'username_locked' using errcode = 'check_violation', hint = 'A username cannot be changed once chosen.';
  end if;
  if old.onboarded_at is not null and new.onboarded_at is distinct from old.onboarded_at then
    raise exception 'onboarded_at is immutable' using errcode = 'check_violation';
  end if;
  if new.birth_date is distinct from old.birth_date and new.birth_date > (current_date - interval '13 years') then
    raise exception 'too_young' using errcode = 'check_violation', hint = 'Users must be 13 or older.';
  end if;
  return new;
end $$;
create trigger a_profiles_guard before update on app.profiles for each row execute function app.profiles_guard();

create function app.refuse_update() returns trigger language plpgsql set search_path = '' as $$
begin raise exception '% rows are immutable', tg_table_name using errcode = 'check_violation'; end $$;
create trigger a_immutable before update on app.food_revisions for each row execute function app.refuse_update();
create trigger a_immutable before update on app.recipe_ingredients for each row execute function app.refuse_update();

-- Muscle shares of an exercise sum to 1 within 0.001, or there are none ("not known"). Same tolerance as muscleAllocationSchema.
create function app.check_muscle_shares() returns trigger language plpgsql set search_path = '' as $$
declare o uuid := coalesce(new.owner_id, old.owner_id); e text := coalesce(new.exercise_id, old.exercise_id); s double precision;
begin
  select sum(share) into s from app.exercise_muscles where owner_id = o and exercise_id = e;
  if s is not null and abs(s - 1) > 0.001 then
    raise exception 'muscle shares of % sum to %', e, s using errcode = 'check_violation', constraint = 'exercise_muscles__share__sum';
  end if;
  return null;
end $$;
create constraint trigger exercise_muscles_sum after insert or update or delete on app.exercise_muscles
  deferrable initially deferred for each row execute function app.check_muscle_shares();

-- An instance's metric_mask equals the bits of its column rows, and it has at least one column.
create function app.check_metric_mask() returns trigger language plpgsql set search_path = '' as $$
declare inst text := tg_argv[0]; mtab text := tg_argv[1]; fk text := tg_argv[2];
        o uuid; id uuid; want bigint; have bigint; n integer;
begin
  if tg_table_name = inst then o := coalesce(new.owner_id, old.owner_id); id := coalesce(new.id, old.id);
  else o := (coalesce(to_jsonb(new), to_jsonb(old)) ->> 'owner_id')::uuid; id := (coalesce(to_jsonb(new), to_jsonb(old)) ->> fk)::uuid; end if;
  execute format('select metric_mask from app.%I where owner_id = $1 and id = $2', inst) into have using o, id;
  if have is null then return null; end if;                    -- instance deleted
  execute format('select coalesce(sum(1::bigint << m.bit), 0), count(*) from app.%I x join app.metrics m on m.id = x.metric_id where x.owner_id = $1 and x.%I = $2', mtab, fk)
    into want, n using o, id;
  if n = 0 or want <> have then
    raise exception '% %: metric_mask % does not match its columns (%)', inst, id, have, want using errcode = 'check_violation', constraint = inst || '__metric_mask__columns';
  end if;
  return null;
end $$;
create constraint trigger template_exercises_mask after insert or update of metric_mask on app.template_exercises deferrable initially deferred
  for each row execute function app.check_metric_mask('template_exercises', 'template_exercise_metrics', 'template_exercise_id');
create constraint trigger template_exercise_metrics_mask after insert or update or delete on app.template_exercise_metrics deferrable initially deferred
  for each row execute function app.check_metric_mask('template_exercises', 'template_exercise_metrics', 'template_exercise_id');
create constraint trigger workout_exercises_mask after insert or update of metric_mask on app.workout_exercises deferrable initially deferred
  for each row execute function app.check_metric_mask('workout_exercises', 'workout_exercise_metrics', 'workout_exercise_id');
create constraint trigger workout_exercise_metrics_mask after insert or update or delete on app.workout_exercise_metrics deferrable initially deferred
  for each row execute function app.check_metric_mask('workout_exercises', 'workout_exercise_metrics', 'workout_exercise_id');

-- A medal names the instance's own exercise.
create function app.check_record_exercise() returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from app.workout_exercises e where e.owner_id = new.owner_id and e.id = new.workout_exercise_id and e.exercise_id = new.exercise_id) then
    raise exception 'record exercise does not match its instance' using errcode = 'check_violation', constraint = 'workout_records__exercise_id__instance';
  end if;
  return null;
end $$;
create constraint trigger workout_records_exercise after insert or update on app.workout_records deferrable initially deferred
  for each row execute function app.check_record_exercise();

-- BEGIN GENERATED workout length: function (npm run db:checks from WORKOUT_MAX_MS)
create function app.workout_max_length() returns interval language sql immutable set search_path = '' as $$ select interval '86400 seconds' $$;
-- END GENERATED workout length: function

-- O5 (owner's answer, every writer): a set's done time lies within its workout, from its start to its end,
-- or to start + its longest length (app.workout_max_length) while it runs. Checked for the written set, and for every set when the workout's
-- times move. The shared handlers check the same rule first (workoutTimesProblem).
create function app.check_set_done_at() returns trigger language plpgsql set search_path = '' as $$
declare o uuid := coalesce(new.owner_id, old.owner_id); w uuid; one uuid;
begin
  if tg_table_name = 'workout_sets' then w := new.workout_id; one := new.id; else w := new.id; end if;
  if exists (select 1 from app.workout_sets s join app.workouts x on x.owner_id = s.owner_id and x.id = s.workout_id
             where s.owner_id = o and s.workout_id = w and (one is null or s.id = one) and s.done_at is not null
               and (s.done_at < x.started_at or s.done_at > coalesce(x.ended_at, x.started_at + app.workout_max_length()))) then
    raise exception 'a set was done outside its workout' using errcode = 'check_violation', constraint = 'workout_sets__done_at__within';
  end if;
  return null;
end $$;
create constraint trigger workout_sets_done_within after insert or update of done_at on app.workout_sets deferrable initially deferred
  for each row execute function app.check_set_done_at();
create constraint trigger workouts_done_within after update of started_at, ended_at on app.workouts deferrable initially deferred
  for each row execute function app.check_set_done_at();

-- Quick add: an entry with no food has exactly one quick-values row; an entry with a food has none.
create function app.check_quick_values() returns trigger language plpgsql set search_path = '' as $$
declare o uuid := coalesce(new.owner_id, old.owner_id); e uuid := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'entry_id', to_jsonb(old) ->> 'id', to_jsonb(old) ->> 'entry_id')::uuid;
        f text; found boolean; has boolean;
begin
  select true, food_id into found, f from app.food_entries where owner_id = o and id = e;
  if found is null then return null; end if;
  has := exists (select 1 from app.food_entry_quick_values where owner_id = o and entry_id = e);
  if (f is null) <> has then
    raise exception 'food entry % quick values mismatch', e using errcode = 'check_violation', constraint = 'food_entries__quick__values';
  end if;
  return null;
end $$;
create constraint trigger food_entries_quick after insert or update of food_id on app.food_entries deferrable initially deferred
  for each row execute function app.check_quick_values();
create constraint trigger food_entry_quick_values_entry after insert or delete on app.food_entry_quick_values deferrable initially deferred
  for each row execute function app.check_quick_values();

-- Sleep segments lie within their session.
create function app.check_segments_in_session() returns trigger language plpgsql set search_path = '' as $$
declare o uuid := coalesce(new.owner_id, old.owner_id);
        sid uuid := coalesce(to_jsonb(new) ->> 'session_id', to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'session_id', to_jsonb(old) ->> 'id')::uuid;
begin
  if exists (select 1 from app.sleep_segments g join app.sleep_sessions s on s.owner_id = g.owner_id and s.id = g.session_id
             where g.owner_id = o and g.session_id = sid and (g.start_at < s.start_at or g.end_at > s.end_at)) then
    raise exception 'a sleep segment lies outside its session' using errcode = 'check_violation', constraint = 'sleep_segments__start_at__within';
  end if;
  return null;
end $$;
create constraint trigger sleep_segments_within after insert or update on app.sleep_segments deferrable initially deferred
  for each row execute function app.check_segments_in_session();
create constraint trigger sleep_sessions_within after update of start_at, end_at on app.sleep_sessions deferrable initially deferred
  for each row execute function app.check_segments_in_session();

-- Tape sites: a side only on sided sites, a pose only on posed sites.
create function app.check_site_shape() returns trigger language plpgsql set search_path = '' as $$
declare s app.measurement_sites;
begin
  select * into s from app.measurement_sites where id = new.site_id;
  if (new.side <> 'none') <> s.sided or (new.pose <> 'none') <> s.posed then
    raise exception 'site % takes side % and pose %', new.site_id, s.sided, s.posed using errcode = 'check_violation', constraint = tg_table_name || '__side__site';
  end if;
  return new;
end $$;
create trigger a_site_shape before insert or update on app.circumference_readings for each row execute function app.check_site_shape();
create trigger a_site_shape before insert or update on app.tracked_sites for each row execute function app.check_site_shape();

-- X-6 guardrail as a database fact: an active plan past the lines (any training or rest energy target
-- below energy_floor_j, or a loss faster than loss_line_kg_per_week) must be confirmed at least that far.
-- And X-6 / O-14: no cut and no loss rate for someone under 18 on the plan's first day.
create function app.check_nutrition_plan() returns trigger language plpgsql security definer set search_path = '' as $$
declare o uuid := coalesce(new.owner_id, old.owner_id);
        pid uuid := coalesce(to_jsonb(new) ->> 'plan_id', to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'plan_id', to_jsonb(old) ->> 'id')::uuid;
        p app.nutrition_plans; low double precision; c_floor double precision; c_loss double precision;
begin
  select * into p from app.nutrition_plans where owner_id = o and id = pid;
  if p.id is null then return null; end if;
  select min(energy_j) into low from app.nutrition_plan_targets where owner_id = o and plan_id = pid and day_kind in ('training','rest');
  -- The confirmation in force (lifestyle 2.6, X-6; confirmationFor in commands/diet.ts): the plan's own,
  -- else that of the latest confirmed active plan starting on or before it.
  select q.confirmed_energy_floor_j, q.confirmed_loss_kg_per_week into c_floor, c_loss from app.nutrition_plans q
   where q.owner_id = o and q.confirmed_at is not null and (q.id = p.id or (q.status = 'active' and q.effective_from <= p.effective_from))
   order by (q.id = p.id) desc, q.effective_from desc limit 1;
  if p.status = 'active' and (low < p.energy_floor_j or -p.rate_kg_per_week > p.loss_line_kg_per_week)
     and (c_floor is null or low < c_floor or -p.rate_kg_per_week > c_loss) then
    raise exception 'plan past the guardrail needs the user''s confirmation' using errcode = 'check_violation', constraint = 'nutrition_plans__status__confirmed';
  end if;
  if app.is_minor_on(o, p.effective_from) and (p.phase = 'cut' or p.rate_kg_per_week < 0) then
    raise exception 'no cut or loss target under 18' using errcode = 'check_violation', constraint = 'nutrition_plans__phase__minor';
  end if;
  if (select count(*) from app.nutrition_plan_targets where owner_id = o and plan_id = pid) <> 3 then
    raise exception 'a plan has training, rest and fasting targets' using errcode = 'check_violation', constraint = 'nutrition_plan_targets__day_kind__all';
  end if;
  return null;
end $$;
create constraint trigger nutrition_plans_guard after insert or update on app.nutrition_plans deferrable initially deferred
  for each row execute function app.check_nutrition_plan();
create constraint trigger nutrition_plan_targets_guard after insert or update or delete on app.nutrition_plan_targets deferrable initially deferred
  for each row execute function app.check_nutrition_plan();

-- ════════════════════════════════════════════════════════════════════════════
-- 16. Privacy: one rule, looked up (spec section 9)
-- ════════════════════════════════════════════════════════════════════════════
-- The one rule for "a minor" (spec §9.3; S5, X-6): under 18 on that day, and a person with no birth
-- date counts as one (onboarding requires a birth date, so only a profile not yet set up has none).
create function app.is_minor_on(uid uuid, day date) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select p.birth_date > day - interval '18 years' from app.profiles p where p.owner_id = uid), true) $$;
create function app.is_minor(uid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_minor_on(uid, current_date) $$;
-- The API asks for the caller only (their own privacy screen), never for anyone else.
create function app.caller_is_minor() returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_minor(sync.uid()) $$;
revoke execute on function app.is_minor_on(uuid, date), app.is_minor(uuid), app.caller_is_minor() from public;
grant execute on function app.caller_is_minor() to swole_api;
create function app.viewer_tier(viewer uuid, owner uuid) returns text language sql stable security definer set search_path = '' as $$
  select case
    when viewer = owner then 'self'
    when viewer = '00000000-0000-0000-0000-00000000f001' then 'friend'      -- preview as a friend (today's stand-in id)
    when viewer = '00000000-0000-0000-0000-000000000000' then 'other'       -- preview as a stranger
    when exists (select 1 from app.blocks where (blocker_id = owner and blocked_id = viewer) or (blocker_id = viewer and blocked_id = owner)) then 'blocked'
    when exists (select 1 from app.friendships where user_a = least(viewer, owner) and user_b = greatest(viewer, owner)) then 'friend'
    else 'other' end $$;
-- May `viewer` see `owner`'s item of this privacy kind? `item_audience` overrides the setting (a workout's own audience).
create function app.can_view(viewer uuid, owner uuid, kind text, item_audience text default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select r.allowed
  from app.audience_rules r
  where r.audience = coalesce(nullif(item_audience, 'default'),
                              (select a.audience from app.privacy_audiences a where a.owner_id = owner and a.privacy_kind = kind),
                              (select k.default_audience from app.privacy_kinds k where k.id = kind))
    and r.viewer_tier = app.viewer_tier(viewer, owner)
    and r.account_visibility = coalesce((select s.account_visibility from app.privacy_settings s where s.owner_id = owner), 'private')
    and r.owner_minor = app.is_minor(owner) $$;
revoke execute on function app.can_view(uuid, uuid, text, text) from public;
grant execute on function app.can_view(uuid, uuid, text, text) to swole_api;
-- BEGIN GENERATED registry (npm run db:registry from packages/shared/src/db/registry.ts)
insert into sync.tables (name, rank, root, root_fk, root_key, root_key_type, key_cols, read_class, write_scope, delete_mode, holds_catalogue) values
  ('profiles', 1, null, null, null, null, array['owner_id'], 'training', null, 'never', false),
  ('unit_preferences', 2, 'profiles', null, null, 'uuid', array['owner_id','quantity_id'], 'training', null, 'hard', false),
  ('privacy_settings', 3, null, null, null, null, array['owner_id'], 'training', null, 'never', false),
  ('privacy_audiences', 4, 'privacy_settings', null, null, 'uuid', array['owner_id','privacy_kind'], 'training', null, 'hard', false),
  ('notification_preferences', 5, 'privacy_settings', null, null, 'uuid', array['owner_id','kind'], 'training', null, 'hard', false),
  ('consents', 6, null, null, null, null, array['owner_id','id'], 'health', null, 'never', false),
  ('data_sources', 7, null, null, null, null, array['owner_id','id'], 'health', null, 'never', false),
  ('lifestyle_settings', 8, null, null, null, null, array['owner_id'], 'health', null, 'never', false),
  ('work_days', 9, 'lifestyle_settings', null, null, 'uuid', array['owner_id','weekday'], 'health', null, 'hard', false),
  ('tracked_sites', 10, 'lifestyle_settings', null, null, 'uuid', array['owner_id','site_id','side','pose'], 'health', null, 'hard', false),
  ('source_preferences', 11, 'lifestyle_settings', null, null, 'uuid', array['owner_id','data_kind'], 'health', null, 'hard', false),
  ('reminder_settings', 12, 'lifestyle_settings', null, null, 'uuid', array['owner_id','kind'], 'health', null, 'hard', false),
  ('meal_slots', 13, null, null, null, null, array['owner_id','id'], 'health', 'write:diet', 'archive', false),
  ('weigh_ins', 14, null, null, null, null, array['owner_id','id'], 'health', 'write:body', 'hard', false),
  ('exercises', 15, null, null, null, null, array['owner_id','id'], 'training', 'write:exercises', 'archive', true),
  ('exercise_aliases', 16, 'exercises', 'exercise_id', 'id', 'text', array['owner_id','exercise_id','alias'], 'training', 'write:exercises', 'hard', true),
  ('exercise_muscles', 17, 'exercises', 'exercise_id', 'id', 'text', array['owner_id','exercise_id','muscle_id'], 'training', 'write:exercises', 'hard', true),
  ('exercise_category_links', 18, 'exercises', 'exercise_id', 'id', 'text', array['owner_id','exercise_id','category_id'], 'training', 'write:exercises', 'hard', true),
  ('exercise_equipment', 19, 'exercises', 'exercise_id', 'id', 'text', array['owner_id','exercise_id','equipment_id'], 'training', 'write:exercises', 'hard', true),
  ('exercise_metrics', 20, 'exercises', 'exercise_id', 'id', 'text', array['owner_id','exercise_id','metric_id'], 'training', 'write:exercises', 'hard', true),
  ('exercise_set_types', 21, 'exercises', 'exercise_id', 'id', 'text', array['owner_id','exercise_id','set_type_id'], 'training', 'write:exercises', 'hard', true),
  ('exercise_preferences', 22, null, null, null, null, array['owner_id','exercise_id'], 'training', 'write:exercises', 'hard', false),
  ('exercise_preference_units', 23, 'exercise_preferences', 'exercise_id', 'exercise_id', 'text', array['owner_id','exercise_id','metric_id'], 'training', 'write:exercises', 'hard', false),
  ('templates', 24, null, null, null, null, array['owner_id','id'], 'training', 'write:templates', 'archive', false),
  ('template_exercises', 25, 'templates', 'template_id', 'id', 'uuid', array['owner_id','id'], 'training', 'write:templates', 'hard', false),
  ('template_exercise_metrics', 26, 'templates', 'template_id', 'id', 'uuid', array['owner_id','template_exercise_id','metric_id'], 'training', 'write:templates', 'hard', false),
  ('template_exercise_set_types', 27, 'templates', 'template_id', 'id', 'uuid', array['owner_id','template_exercise_id','set_type_id'], 'training', 'write:templates', 'hard', false),
  ('template_sets', 28, 'templates', 'template_id', 'id', 'uuid', array['owner_id','id'], 'training', 'write:templates', 'hard', false),
  ('routines', 29, null, null, null, null, array['owner_id','id'], 'training', 'write:routines', 'archive', false),
  ('routine_weekly_days', 30, 'routines', 'routine_id', 'id', 'uuid', array['owner_id','routine_id','weekday'], 'training', 'write:routines', 'hard', false),
  ('routine_rotation_days', 31, 'routines', 'routine_id', 'id', 'uuid', array['owner_id','routine_id','weekday'], 'training', 'write:routines', 'hard', false),
  ('routine_rotation_steps', 32, 'routines', 'routine_id', 'id', 'uuid', array['owner_id','routine_id','step'], 'training', 'write:routines', 'hard', false),
  ('routine_history', 33, 'routines', 'routine_id', 'id', 'uuid', array['owner_id','routine_id','ordinal'], 'training', 'write:routines', 'hard', false),
  ('workouts', 34, null, null, null, null, array['owner_id','id'], 'training', 'write:workouts', 'hard', false),
  ('workout_exercises', 35, 'workouts', 'workout_id', 'id', 'uuid', array['owner_id','id'], 'training', 'write:workouts', 'hard', false),
  ('workout_exercise_metrics', 36, 'workouts', 'workout_id', 'id', 'uuid', array['owner_id','workout_exercise_id','metric_id'], 'training', 'write:workouts', 'hard', false),
  ('workout_exercise_set_types', 37, 'workouts', 'workout_id', 'id', 'uuid', array['owner_id','workout_exercise_id','set_type_id'], 'training', 'write:workouts', 'hard', false),
  ('workout_sets', 38, 'workouts', 'workout_id', 'id', 'uuid', array['owner_id','id'], 'training', 'write:workouts', 'hard', false),
  ('workout_records', 39, 'workouts', 'workout_id', 'id', 'uuid', array['owner_id','id'], 'training', 'write:workouts', 'hard', false),
  ('workout_companions', 40, 'workouts', 'workout_id', 'id', 'uuid', array['owner_id','workout_id','companion_id'], 'training', 'write:workouts', 'hard', false),
  ('shares', 41, null, null, null, null, array['owner_id','id'], 'training', null, 'archive', false),
  ('foods', 42, null, null, null, null, array['owner_id','id'], 'health', 'write:diet', 'archive', true),
  ('food_revisions', 43, 'foods', 'food_id', 'id', 'text', array['owner_id','food_id','revision'], 'health', 'write:diet', 'never', true),
  ('recipe_ingredients', 44, 'foods', 'food_id', 'id', 'text', array['owner_id','food_id','revision','position'], 'health', 'write:diet', 'never', true),
  ('food_portions', 45, 'foods', 'food_id', 'id', 'text', array['owner_id','food_id','id'], 'health', 'write:diet', 'hard', true),
  ('saved_meals', 46, null, null, null, null, array['owner_id','id'], 'health', 'write:diet', 'archive', false),
  ('saved_meal_items', 47, 'saved_meals', 'saved_meal_id', 'id', 'uuid', array['owner_id','saved_meal_id','position'], 'health', 'write:diet', 'hard', false),
  ('daily_stacks', 48, null, null, null, null, array['owner_id','id'], 'health', 'write:diet', 'archive', false),
  ('daily_stack_items', 49, 'daily_stacks', 'stack_id', 'id', 'uuid', array['owner_id','stack_id','position'], 'health', 'write:diet', 'hard', false),
  ('food_entries', 50, null, null, null, null, array['owner_id','id'], 'health', 'write:diet', 'hard', false),
  ('food_entry_quick_values', 51, 'food_entries', 'entry_id', 'id', 'uuid', array['owner_id','entry_id'], 'health', 'write:diet', 'hard', false),
  ('nutrition_plans', 52, null, null, null, null, array['owner_id','id'], 'health', 'write:diet', 'hard', false),
  ('nutrition_plan_targets', 53, 'nutrition_plans', 'plan_id', 'id', 'uuid', array['owner_id','plan_id','day_kind'], 'health', 'write:diet', 'hard', false),
  ('nutrition_plan_pinned_nutrients', 54, 'nutrition_plans', 'plan_id', 'id', 'uuid', array['owner_id','plan_id','nutrient_id'], 'health', 'write:diet', 'hard', false),
  ('day_statuses', 55, null, null, null, null, array['owner_id','day'], 'health', 'write:diet', 'hard', false),
  ('water_entries', 56, null, null, null, null, array['owner_id','id'], 'health', 'write:diet', 'hard', false),
  ('body_fat_readings', 57, null, null, null, null, array['owner_id','id'], 'health', 'write:body', 'hard', false),
  ('body_composition_readings', 58, null, null, null, null, array['owner_id','id'], 'health', null, 'hard', false),
  ('circumference_readings', 59, null, null, null, null, array['owner_id','id'], 'health', 'write:body', 'hard', false),
  ('cycle_markers', 60, null, null, null, null, array['owner_id','id'], 'private', null, 'hard', false),
  ('body_photos', 61, null, null, null, null, array['owner_id','id'], 'private', null, 'hard', false),
  ('sleep_sessions', 62, null, null, null, null, array['owner_id','id'], 'health', 'write:sleep', 'hard', false),
  ('sleep_segments', 63, 'sleep_sessions', 'session_id', 'id', 'uuid', array['owner_id','session_id','start_at'], 'health', 'write:sleep', 'hard', false),
  ('sleep_session_vitals', 64, 'sleep_sessions', 'session_id', 'id', 'uuid', array['owner_id','session_id','vital_id'], 'health', 'write:sleep', 'hard', false),
  ('sleep_session_tags', 65, 'sleep_sessions', 'session_id', 'id', 'uuid', array['owner_id','session_id','tag_id'], 'health', 'write:sleep', 'hard', false),
  ('sleep_checkins', 66, null, null, null, null, array['owner_id','day'], 'health', 'write:sleep', 'hard', false),
  ('sleep_checkin_tags', 67, 'sleep_checkins', 'day', 'day', 'date', array['owner_id','day','tag_id'], 'health', 'write:sleep', 'hard', false),
  ('step_counts', 68, null, null, null, null, array['owner_id','day','source_id'], 'health', null, 'hard', false),
  ('photo_keys', 69, null, null, null, null, array['owner_id'], 'private', null, 'never', false);
insert into sync.column_writers (table_name, column_name, actor_kind) values
  ('nutrition_plans','confirmed_at','app'), ('nutrition_plans','confirmed_energy_floor_j','app'), ('nutrition_plans','confirmed_loss_kg_per_week','app');
select sync.register(name) from sync.tables order by rank;
-- END GENERATED registry
-- ════════════════════════════════════════════════════════════════════════════
-- 17. Server-owned tables: RLS for the API role, security-definer doors
-- ════════════════════════════════════════════════════════════════════════════
alter table app.devices enable row level security;
create policy own on app.devices for all to swole_api using (owner_id = (select sync.uid()) and (select sync.actor_kind()) = 'app')
  with check (owner_id = (select sync.uid()) and (select sync.actor_kind()) = 'app');
grant select, insert, update, delete on app.devices to swole_api;

alter table app.access_grants enable row level security;
alter table app.access_grant_scopes enable row level security;
create policy own_app on app.access_grants for all to swole_api using (owner_id = (select sync.uid()) and (select sync.actor_kind()) = 'app')
  with check (owner_id = (select sync.uid()) and (select sync.actor_kind()) = 'app');
create policy own_app on app.access_grant_scopes for all to swole_api using (owner_id = (select sync.uid()) and (select sync.actor_kind()) = 'app')
  with check (owner_id = (select sync.uid()) and (select sync.actor_kind()) = 'app');
grant select, insert, update, delete on app.access_grants, app.access_grant_scopes to swole_api;
-- A scope that requires another (app.agent_scopes.requires, from SCOPE_REQUIRES: every lifestyle write
-- scope needs read:health) is granted only with it: checked at commit, so a grant's scopes may be
-- written in any order, and dropping the required one while a dependent stays is refused too.
create function app.check_grant_requires() returns trigger language plpgsql security definer set search_path = '' as $$
declare o uuid := coalesce(new.owner_id, old.owner_id); k text := coalesce(new.principal_kind, old.principal_kind);
        p text := coalesce(new.principal_id, old.principal_id); bad record;
begin
  select g.scope_id, s.requires into bad
  from app.access_grant_scopes g join app.agent_scopes s on s.id = g.scope_id
  where g.owner_id = o and g.principal_kind = k and g.principal_id = p and s.requires is not null
    and not exists (select 1 from app.access_grant_scopes h where h.owner_id = o and h.principal_kind = k and h.principal_id = p and h.scope_id = s.requires)
  limit 1;
  if found then
    raise exception '% is granted only with %', bad.scope_id, bad.requires
      using errcode = 'check_violation', constraint = 'access_grant_scopes__scope_id__requires', detail = bad.scope_id || ' ' || bad.requires;
  end if;
  return null;
end $$;
create constraint trigger access_grant_scopes_requires after insert or update or delete on app.access_grant_scopes deferrable initially deferred
  for each row execute function app.check_grant_requires();

-- The agent principal: called before sync.begin to learn an agent's name and scopes.
create function app.principal_of(p_owner uuid, p_client_id text) returns table (display_name text, scopes text)
language sql stable security definer set search_path = '' as $$
  select g.display_name, string_agg(s.scope_id, ',' order by s.scope_id)
  from app.access_grants g join app.access_grant_scopes s using (owner_id, principal_kind, principal_id)
  where g.owner_id = p_owner and g.principal_kind = 'agent' and g.principal_id = p_client_id
  group by g.display_name $$;
revoke execute on function app.principal_of(uuid, text) from public;
grant execute on function app.principal_of(uuid, text) to swole_api;
-- When an agent was last used (Connected agents): written on the agent's own calls, whose actor may not
-- write grants (not in the build spec, which had no door for it).
create function app.touch_access_grant(p_owner uuid, p_client_id text) returns void language sql security definer set search_path = '' as $$
  update app.access_grants set last_used_at = now() where owner_id = p_owner and principal_kind = 'agent' and principal_id = p_client_id $$;
revoke execute on function app.touch_access_grant(uuid, text) from public;
grant execute on function app.touch_access_grant(uuid, text) to swole_api;

-- "<agent> is editing": the runner's hint just before an agent's commit (ADR 0030), on the owner's own
-- topic only. The app's own commands send none.
create function sync.signal_editing(payload jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  if sync.uid() is null or sync.actor_kind() <> 'agent' then return; end if;
  perform app.live_signal(sync.uid(), 'editing', payload);
end $$;
revoke execute on function sync.signal_editing(jsonb) from public;
grant execute on function sync.signal_editing(jsonb) to swole_api;

-- Push tokens are unique across accounts (one phone, several sign-ins): the caller's device takes the
-- token from any other row, then keeps it. Null clears the caller's own (signed out).
create function app.claim_push_token(p_device uuid, p_token text) returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := sync.uid();
begin
  if uid is null or sync.actor_kind() <> 'app' then raise exception 'claim_push_token needs the user''s own app' using errcode = 'insufficient_privilege'; end if;
  if p_token is not null then update app.devices set push_token = null where push_token = p_token and not (owner_id = uid and id = p_device); end if;
  update app.devices set push_token = p_token, last_seen_at = now() where owner_id = uid and id = p_device;
  return found;
end $$;
-- Tokens Expo reports as gone, whoever holds them (the jobs worker).
create function app.drop_push_tokens(p_tokens text[]) returns void language sql security definer set search_path = '' as $$
  update app.devices set push_token = null where push_token = any (p_tokens) $$;
-- Usernames are unique across accounts; RLS lets the API see only the caller's own profile.
create function app.username_available(p_username text) returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from app.profiles where username = p_username) $$;
revoke execute on function app.claim_push_token(uuid, text), app.drop_push_tokens(text[]), app.username_available(text) from public;
grant execute on function app.claim_push_token(uuid, text), app.drop_push_tokens(text[]), app.username_available(text) to swole_api;

-- Catalogue-only tables: public reference data.
grant select on app.accounts, app.catalog_releases, app.food_aliases, app.exercise_search_vectors, app.food_search_vectors to swole_api;
-- The API sees only the caller's own account row (whether it still exists); other users are never listed.
alter table app.accounts enable row level security;
create policy own on app.accounts for select to swole_api using (id = (select sync.uid()));

-- Social tables: no table grants. The app.social_* security-definer functions below (today's
-- public.social_* ported onto these tables) are the only door, each executable by swole_api only.
-- The API names the viewer from a verified first-party token. Every visibility question is
-- app.can_view (the audience truth table); these functions hold no audience logic of their own.
-- `lim` is packages/shared SOCIAL_LIMITS as JSON, passed by the API on every call: the limits have
-- one source (the build spec deleted social_limit(); its parity test went with it).
-- An item is a share or a workout; its key is '<kind>.<owner>.<id>'.

-- Who reads `owner`'s data while `viewer` looks at `subject`'s profile: the viewer, except that the
-- S7 stand-in friend is a friend of the previewed profile only and a stranger to everyone else.
create function app.social_reader(viewer uuid, owner uuid, subject uuid) returns uuid language sql immutable set search_path = '' as $$
  select case when viewer = '00000000-0000-0000-0000-00000000f001' and owner is distinct from subject
    then '00000000-0000-0000-0000-000000000000'::uuid else viewer end $$;

create function app.social_blocked(x uuid, y uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.blocks b where (b.blocker_id = x and b.blocked_id = y) or (b.blocker_id = y and b.blocked_id = x)) $$;
create function app.social_friends(x uuid, y uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.friendships f where f.user_a = least(x, y) and f.user_b = greatest(x, y)) $$;

-- How `viewer` relates to `uid`, and the request's id. A decline is never announced: the sender keeps
-- seeing Requested until the request expires.
create function app.social_relationship(viewer uuid, uid uuid, lim jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  with fresh as (select now() - make_interval(days => (lim ->> 'requestExpiryDays')::int) as t)
  select case
    when viewer = uid then jsonb_build_object('relationship', 'self', 'requestId', null)
    when app.social_friends(viewer, uid) then jsonb_build_object('relationship', 'friends', 'requestId', null)
    when exists (select 1 from app.friend_requests r where r.from_id = uid and r.to_id = viewer and r.status = 'pending' and r.created_at > (select t from fresh))
      then jsonb_build_object('relationship', 'incoming', 'requestId',
             (select r.id from app.friend_requests r where r.from_id = uid and r.to_id = viewer and r.status = 'pending' order by r.created_at desc limit 1))
    when exists (select 1 from app.friend_requests r where r.from_id = viewer and r.to_id = uid and r.status in ('pending','declined') and r.created_at > (select t from fresh))
      then jsonb_build_object('relationship', 'requested', 'requestId',
             (select r.id from app.friend_requests r where r.from_id = viewer and r.to_id = uid and r.status in ('pending','declined') order by r.created_at desc limit 1))
    else jsonb_build_object('relationship', 'none', 'requestId', null) end $$;

create function app.social_card(viewer uuid, uid uuid, lim jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.owner_id, 'username', p.username, 'displayName', p.display_name,
           'avatarPath', p.avatar_path, 'providerAvatarUrl', p.provider_avatar_url) || app.social_relationship(viewer, p.owner_id, lim)
  from app.profiles p where p.owner_id = uid and p.username is not null $$;

-- A workout's rows, table by table, as the API's workout aggregate reads them (viewer copies are made in TypeScript).
create function app.social_workout_rows(owner uuid, workout uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'workouts', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workouts t where t.owner_id = owner and t.id = workout),
    'workout_exercises', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workout_exercises t where t.owner_id = owner and t.workout_id = workout),
    'workout_exercise_metrics', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workout_exercise_metrics t where t.owner_id = owner and t.workout_id = workout),
    'workout_exercise_set_types', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workout_exercise_set_types t where t.owner_id = owner and t.workout_id = workout),
    'workout_sets', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workout_sets t where t.owner_id = owner and t.workout_id = workout),
    'workout_records', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workout_records t where t.owner_id = owner and t.workout_id = workout),
    'workout_companions', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workout_companions t where t.owner_id = owner and t.workout_id = workout)) $$;
create function app.social_exercise_rows(owner uuid, exercise text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'exercises', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.exercises t where t.owner_id = owner and t.id = exercise),
    'exercise_aliases', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.exercise_aliases t where t.owner_id = owner and t.exercise_id = exercise),
    'exercise_muscles', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.exercise_muscles t where t.owner_id = owner and t.exercise_id = exercise),
    'exercise_category_links', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.exercise_category_links t where t.owner_id = owner and t.exercise_id = exercise),
    'exercise_equipment', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.exercise_equipment t where t.owner_id = owner and t.exercise_id = exercise),
    'exercise_metrics', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.exercise_metrics t where t.owner_id = owner and t.exercise_id = exercise),
    'exercise_set_types', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.exercise_set_types t where t.owner_id = owner and t.exercise_id = exercise)) $$;

-- ── search and profiles ──────────────────────────────────────────────────────

create function app.social_search(viewer uuid, q text, lim jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  with term as (select lower(btrim(q)) as t, replace(replace(replace(lower(btrim(q)), '\', '\\'), '%', '\%'), '_', '\_') as pat)
  select coalesce(jsonb_agg(app.social_card(viewer, x.owner_id, lim) order by x.exact desc, x.username), '[]'::jsonb)
  from (
    select p.owner_id, p.username, p.username = (select t from term) as exact
    from app.profiles p join app.privacy_settings s on s.owner_id = p.owner_id
    where p.username is not null and p.onboarded_at is not null and p.owner_id <> viewer
      and not app.social_blocked(viewer, p.owner_id)
      and s.discoverable                                    -- switched off (S6): not found; a QR code or invite link still opens the profile
      and (p.username = (select t from term)
           or (not app.is_minor(p.owner_id)
               and (p.username like (select pat from term) || '%' or lower(p.display_name) like '%' || (select pat from term) || '%')))
    order by (p.username = (select t from term)) desc, p.username
    limit (lim ->> 'searchResults')::int
  ) x $$;

-- The header of a profile and what this viewer may open. Null when not found or blocked.
-- A friend's diet, sleep or body rows for the summaries friends see (lifestyle 2.12, ADR 0029):
-- rows only, under the one access rule (app.can_view for that privacy kind); every figure is
-- computed in packages/shared (social-lifestyle.ts) by the same functions the owner's own screens
-- use, never in SQL. The API returns the summary, never these rows.
create function app.social_lifestyle_rows(viewer uuid, owner uuid, data_kind text, from_day date, to_day date) returns jsonb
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
      'weighIns', coalesce((select jsonb_agg(to_jsonb(w)) from app.weigh_ins w where w.owner_id = owner and w.day between from_day and to_day), '[]'::jsonb),
      'sources', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind) order by d.seq, d.id) from app.data_sources d where d.owner_id = owner), '[]'::jsonb),
      'preferences', coalesce((select jsonb_agg(jsonb_build_object('dataKind', p.data_kind, 'sourceId', p.source_id)) from app.source_preferences p where p.owner_id = owner), '[]'::jsonb),
      'rateWindowDays', (select st.rate_window_days from app.lifestyle_settings st where st.owner_id = owner),
      'hideNumbers', (select st.hide_numbers from app.lifestyle_settings st where st.owner_id = owner))
  end end $$;

create function app.social_profile(viewer uuid, uname text, lim jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p app.profiles; s app.privacy_settings; tier text; acct text; open boolean; can_body boolean; w app.weigh_ins;
begin
  select * into p from app.profiles where username = lower(uname) and onboarded_at is not null;
  if not found then return null; end if;
  tier := app.viewer_tier(viewer, p.owner_id);
  if tier = 'blocked' then return null; end if;
  select * into s from app.privacy_settings where owner_id = p.owner_id;
  acct := case when app.is_minor(p.owner_id) then 'private' else coalesce(s.account_visibility, 'private') end;
  open := tier in ('self', 'friend') or acct = 'public';
  can_body := app.can_view(viewer, p.owner_id, 'body');
  select * into w from app.weigh_ins where owner_id = p.owner_id order by at desc, id desc limit 1;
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
    'body', case when open and can_body then jsonb_build_object('bodyMassKg', w.mass_kg, 'statureM', p.stature_m, 'sex', p.sex) end,
    'muted', exists (select 1 from app.friend_mutes m where m.owner_id = viewer and m.friend_id = p.owner_id),
    'ownerId', p.owner_id);
end $$;

-- ── requests and friends ─────────────────────────────────────────────────────

-- Adds (or refreshes) one notification, queues its push as a job in the same transaction (the jobs
-- worker sends it, with retries), and returns its id. The only place notifications are made.
create function app.social_notify(recipient uuid, p_kind text, actor uuid, p_item_owner uuid, p_share uuid, p_workout uuid, p_companion uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare n uuid;
begin
  insert into app.notifications (id, recipient_id, kind, actor_id, item_owner_id, share_id, workout_id, companion_id)
  values (gen_random_uuid(), recipient, p_kind, actor, p_item_owner, p_share, p_workout, p_companion)
  on conflict (recipient_id, kind, actor_id, share_id, workout_id) do update
    set created_at = now(), read_at = null, push_due = true, companion_id = excluded.companion_id
  returning id into n;
  insert into private.jobs (owner_id, kind, payload) values (recipient, 'push', jsonb_build_object('notificationIds', jsonb_build_array(n)));
  return n;
end $$;

-- Accept or decline a request sent to the viewer. A decline is silent.
create function app.social_answer_request(viewer uuid, request_id uuid, accept boolean, lim jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r app.friend_requests; n uuid;
begin
  select * into r from app.friend_requests where id = request_id and to_id = viewer and status = 'pending' for update;
  if not found or app.social_blocked(viewer, r.from_id) then return jsonb_build_object('result', 'not_found'); end if;
  update app.friend_requests set status = case when accept then 'accepted' else 'declined' end, answered_at = now() where id = r.id;
  -- Answered either way, so it no longer waits in the notifications (or the Network tab's count).
  delete from app.notifications where recipient_id = viewer and kind = 'friend_request' and actor_id = r.from_id;
  if not accept then return jsonb_build_object('result', 'declined'); end if;
  insert into app.friendships (user_a, user_b) values (least(viewer, r.from_id), greatest(viewer, r.from_id)) on conflict do nothing;
  update app.friend_requests set status = 'accepted', answered_at = now() where from_id = viewer and to_id = r.from_id and status in ('pending','declined');
  n := app.social_notify(r.from_id, 'friend_accept', viewer, null, null, null, null);
  return jsonb_build_object('result', 'accepted', 'notification', n);
end $$;

-- Send a request. If they already asked me, this accepts theirs. result: sent | accepted |
-- already_friends | already_requested | not_found | rate_limited | too_many_pending.
create function app.social_request(viewer uuid, uname text, lim jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare target uuid; theirs uuid; n uuid; fresh timestamptz := now() - make_interval(days => (lim ->> 'requestExpiryDays')::int);
begin
  select p.owner_id into target from app.profiles p where p.username = lower(uname) and p.onboarded_at is not null;
  if target is null or target = viewer or app.social_blocked(viewer, target) then return jsonb_build_object('result', 'not_found'); end if;
  if app.social_friends(viewer, target) then return jsonb_build_object('result', 'already_friends'); end if;
  select r.id into theirs from app.friend_requests r where r.from_id = target and r.to_id = viewer and r.status = 'pending' and r.created_at > fresh
    order by r.created_at desc limit 1;
  if theirs is not null then return app.social_answer_request(viewer, theirs, true, lim); end if;
  -- Expired ones free the pair for a new request.
  update app.friend_requests set status = 'expired', answered_at = now()
    where from_id = viewer and to_id = target and status in ('pending','declined') and created_at <= fresh;
  if exists (select 1 from app.friend_requests r where r.from_id = viewer and r.to_id = target and r.status in ('pending','declined')) then
    return jsonb_build_object('result', 'already_requested');
  end if;
  if (select count(*) from app.friend_requests r where r.from_id = viewer and r.created_at > now() - interval '1 day') >= (lim ->> 'requestsPerDay')::int then
    return jsonb_build_object('result', 'rate_limited');
  end if;
  if (select count(*) from app.friend_requests r where r.from_id = viewer and r.status = 'pending' and r.created_at > fresh) >= (lim ->> 'pendingRequests')::int then
    return jsonb_build_object('result', 'too_many_pending');
  end if;
  insert into app.friend_requests (id, from_id, to_id) values (gen_random_uuid(), viewer, target);
  n := app.social_notify(target, 'friend_request', viewer, null, null, null, null);
  return jsonb_build_object('result', 'sent', 'notification', n);
end $$;

create function app.social_cancel_request(viewer uuid, request_id uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare r app.friend_requests;
begin
  update app.friend_requests set status = 'cancelled', answered_at = now()
    where id = request_id and from_id = viewer and status in ('pending','declined') returning * into r;
  if not found then return false; end if;
  delete from app.notifications where recipient_id = r.to_id and kind = 'friend_request' and actor_id = viewer;
  return true;
end $$;

-- Silent and mutual; the mutes go with the friendship (FK cascade).
create function app.social_remove_friend(viewer uuid, other uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from app.friendships where user_a = least(viewer, other) and user_b = greatest(viewer, other);
  if not found then return false; end if;
  update app.friend_requests set status = 'cancelled', answered_at = now()
    where ((from_id = viewer and to_id = other) or (from_id = other and to_id = viewer)) and status in ('pending','declined');
  return true;
end $$;

create function app.social_mute(viewer uuid, other uuid, muted boolean) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not app.social_friends(viewer, other) then return false; end if;
  if muted then insert into app.friend_mutes (owner_id, friend_id) values (viewer, other) on conflict do nothing;
  else delete from app.friend_mutes where owner_id = viewer and friend_id = other; end if;
  return true;
end $$;

-- Block: ends the friendship, requests, tag answers and notifications both ways; the other person is
-- not told. The tags themselves are the owner's workout rows: they stay, and every view leaves a blocked
-- person out.
create function app.social_block(viewer uuid, other uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if viewer = other or not exists (select 1 from app.accounts a where a.id = other and a.kind = 'person') then return false; end if;
  insert into app.blocks (blocker_id, blocked_id) values (viewer, other) on conflict do nothing;
  delete from app.friendships where user_a = least(viewer, other) and user_b = greatest(viewer, other);
  update app.friend_requests set status = 'cancelled', answered_at = now()
    where ((from_id = viewer and to_id = other) or (from_id = other and to_id = viewer)) and status in ('pending','declined');
  delete from app.companion_answers where (owner_id = viewer and companion_id = other) or (owner_id = other and companion_id = viewer);
  delete from app.notifications where (recipient_id = viewer and actor_id = other) or (recipient_id = other and actor_id = viewer);
  return true;
end $$;

create function app.social_unblock(viewer uuid, other uuid) returns boolean language sql security definer set search_path = '' as $$
  with d as (delete from app.blocks where blocker_id = viewer and blocked_id = other returning 1) select exists (select 1 from d) $$;

create function app.social_lists(viewer uuid, lim jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  with fresh as (select now() - make_interval(days => (lim ->> 'requestExpiryDays')::int) as t)
  select jsonb_build_object(
    'incoming', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'from', app.social_card(viewer, r.from_id, lim), 'at', r.created_at) order by r.created_at desc)
                 from app.friend_requests r
                 where r.to_id = viewer and r.status = 'pending' and r.created_at > (select t from fresh) and not app.social_blocked(viewer, r.from_id)), '[]'::jsonb),
    'sent', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'to', app.social_card(viewer, r.to_id, lim), 'at', r.created_at) order by r.created_at desc)
                 from app.friend_requests r
                 where r.from_id = viewer and r.status in ('pending','declined') and r.created_at > (select t from fresh)), '[]'::jsonb),
    'friends', coalesce((select jsonb_agg(app.social_card(viewer, x.other, lim)
                   || jsonb_build_object('muted', exists (select 1 from app.friend_mutes m where m.owner_id = viewer and m.friend_id = x.other)))
                 from (select case when f.user_a = viewer then f.user_b else f.user_a end as other
                       from app.friendships f where f.user_a = viewer or f.user_b = viewer) x), '[]'::jsonb),
    'blocked', coalesce((select jsonb_agg(jsonb_build_object('id', p.owner_id, 'username', p.username, 'displayName', p.display_name,
                   'avatarPath', p.avatar_path, 'providerAvatarUrl', p.provider_avatar_url, 'at', b.created_at) order by b.created_at desc)
                 from app.blocks b join app.profiles p on p.owner_id = b.blocked_id where b.blocker_id = viewer), '[]'::jsonb)) $$;

-- A user's friends, if the viewer may see that list.
create function app.social_friends_of(viewer uuid, owner uuid, lim jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.can_view(viewer, owner, 'friends_list') then
    coalesce((select jsonb_agg(app.social_card(viewer, x.other, lim) || jsonb_build_object('muted', false))
      from (select case when f.user_a = owner then f.user_b else f.user_a end as other from app.friendships f where f.user_a = owner or f.user_b = owner) x
      where not app.social_blocked(viewer, x.other) and app.social_card(viewer, x.other, lim) is not null), '[]'::jsonb) end $$;

-- ── what others see: workouts, shares, feed ──────────────────────────────────

-- Workouts and shares this viewer may see, newest first, with their rows (viewer copies are made by
-- the API). `profile_owner` null = the feed (self + unmuted friends); else one profile's activity,
-- plus workouts others tagged it in and it accepted, read by the stand-in reader (social_reader).
create function app.social_items(viewer uuid, profile_owner uuid, before_at timestamptz, before_key text, lim jsonb,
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

-- One item by its key, if the viewer may see it (same shape as a social_items row).
create function app.social_item(viewer uuid, item_kind text, owner uuid, item uuid, lim jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select r from jsonb_array_elements(app.social_items(viewer, owner, null, null, lim, item_kind, item)) r
  where (r ->> 'ownerId')::uuid = owner limit 1 $$;

-- A workout set to Only me by hand stays out of everything others see: its PRs, stats and the leaderboard.
-- Workouts with medals whose records the viewer may see, oldest first.
create function app.social_record_workouts(viewer uuid, owner uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.can_view(viewer, owner, 'records') then
    coalesce((select jsonb_agg(app.social_workout_rows(owner, w.id) order by w.started_at)
      from app.workouts w
      where w.owner_id = owner and w.ended_at is not null and w.audience <> 'only_me'
        and exists (select 1 from app.workout_records r where r.owner_id = owner and r.workout_id = w.id)), '[]'::jsonb) end $$;

-- Finished workouts since `since` for a stats summary; null when the viewer may not see that owner's stats.
create function app.social_stat_workouts(viewer uuid, owner uuid, since timestamptz) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.can_view(viewer, owner, 'stats') then
    coalesce((select jsonb_agg(app.social_workout_rows(owner, w.id))
      from app.workouts w where w.owner_id = owner and w.started_at >= since and w.ended_at is not null and w.audience <> 'only_me'), '[]'::jsonb) end $$;

-- Weekly leaderboard (S14): the viewer and friends who opted in, with their finished workouts since `since`.
create function app.social_leaderboard(viewer uuid, since timestamptz, lim jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('user', app.social_card(viewer, x.uid, lim), 'workouts',
           coalesce((select jsonb_agg(app.social_workout_rows(x.uid, w.id)) from app.workouts w
                     where w.owner_id = x.uid and w.started_at >= since and w.ended_at is not null and w.audience <> 'only_me'), '[]'::jsonb))), '[]'::jsonb)
  from (
    select o.uid from (
      select viewer as uid
      union
      select case when f.user_a = viewer then f.user_b else f.user_a end from app.friendships f where f.user_a = viewer or f.user_b = viewer
    ) o join app.privacy_settings s on s.owner_id = o.uid
    where s.leaderboard and not app.is_minor(o.uid) and app.social_card(viewer, o.uid, lim) is not null
  ) x $$;

-- S9: a friend's workout to copy, with their own exercises it uses, if they allow copying and the viewer may see it.
create function app.social_copy_source(viewer uuid, owner uuid, workout uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('workout', app.social_workout_rows(owner, w.id), 'exercises',
           coalesce((select jsonb_agg(app.social_exercise_rows(owner, e.id))
                     from app.exercises e where e.owner_id = owner
                       and e.id in (select x.exercise_id from app.workout_exercises x where x.owner_id = owner and x.workout_id = w.id)), '[]'::jsonb))
  from app.workouts w join app.privacy_settings s on s.owner_id = w.owner_id
  where w.owner_id = owner and w.id = workout
    and app.viewer_tier(viewer, owner) = 'friend' and s.allow_copy
    and app.can_view(viewer, owner, 'workouts', w.audience) $$;

-- Body fraction of the exercises named (catalogue and the owner's own), for viewer copies.
create function app.social_body_fractions(owner uuid, ids text[]) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.id, e.body_fraction), '{}'::jsonb)
  from app.exercises e where e.id = any (ids) and e.owner_id in (owner, '00000000-0000-0000-0000-0000000000ca') $$;

-- What a viewer's copy of this owner's workouts keeps: body figures, records, weights.
create function app.social_view_flags(viewer uuid, owner uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'showBody', app.can_view(viewer, owner, 'body'),
    'showRecords', app.can_view(viewer, owner, 'records'),
    'hideWeights', viewer <> owner and coalesce((select s.hide_weights_by_default from app.privacy_settings s where s.owner_id = owner), false)) $$;

-- ── cheers, comments ─────────────────────────────────────────────────────────

create function app.social_cheer(viewer uuid, item_kind text, owner uuid, item uuid, cheer boolean, lim jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare n uuid; added integer;
begin
  if app.social_item(viewer, item_kind, owner, item, lim) is null then return jsonb_build_object('result', 'not_found'); end if;
  if cheer then
    insert into app.cheers (id, item_owner_id, share_id, workout_id, user_id)
    values (gen_random_uuid(), owner, case when item_kind = 'share' then item end, case when item_kind = 'workout' then item end, viewer)
    on conflict do nothing;
    get diagnostics added = row_count;
    if added > 0 and owner <> viewer then
      n := app.social_notify(owner, 'cheer', viewer, owner, case when item_kind = 'share' then item end, case when item_kind = 'workout' then item end, null);
    end if;
  else
    delete from app.cheers c where c.item_owner_id = owner and c.user_id = viewer
      and (case when item_kind = 'share' then c.share_id else c.workout_id end) = item;
  end if;
  return jsonb_build_object('result', 'ok', 'notification', n);
end $$;

-- Who cheered an item the viewer may see.
create function app.social_cheerers(viewer uuid, item_kind text, owner uuid, item uuid, lim jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.social_item(viewer, item_kind, owner, item, lim) is not null then
    coalesce((select jsonb_agg(app.social_card(viewer, c.user_id, lim) order by c.created_at desc)
      from app.cheers c where c.item_owner_id = owner and (case when item_kind = 'share' then c.share_id else c.workout_id end) = item
        and not app.social_blocked(viewer, c.user_id)), '[]'::jsonb) end $$;

-- The owner removes someone's cheer from their own item.
create function app.social_remove_cheer(viewer uuid, item_kind text, item uuid, cheerer uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from app.cheers c where c.item_owner_id = viewer and c.user_id = cheerer and (case when item_kind = 'share' then c.share_id else c.workout_id end) = item;
  return found;
end $$;

create function app.social_comments(viewer uuid, item_kind text, owner uuid, item uuid, lim jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.social_item(viewer, item_kind, owner, item, lim) is not null then
    coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'author', app.social_card(viewer, c.user_id, lim), 'body', c.body,
                'at', c.created_at, 'mine', c.user_id = viewer) order by c.created_at)
      from app.comments c where c.item_owner_id = owner and (case when item_kind = 'share' then c.share_id else c.workout_id end) = item
        and c.deleted_at is null and not app.social_blocked(viewer, c.user_id)), '[]'::jsonb) end $$;

create function app.social_comment(viewer uuid, item_kind text, owner uuid, item uuid, body text, lim jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid := gen_random_uuid(); n uuid;
begin
  if app.social_item(viewer, item_kind, owner, item, lim) is null then return jsonb_build_object('result', 'not_found'); end if;
  insert into app.comments (id, item_owner_id, share_id, workout_id, user_id, body)
  values (cid, owner, case when item_kind = 'share' then item end, case when item_kind = 'workout' then item end, viewer, btrim(body));
  if owner <> viewer then
    n := app.social_notify(owner, 'comment', viewer, owner, case when item_kind = 'share' then item end, case when item_kind = 'workout' then item end, null);
  end if;
  return jsonb_build_object('result', 'ok', 'id', cid, 'notification', n);
end $$;

-- The author, or the owner of the post, may delete a comment.
create function app.social_delete_comment(viewer uuid, comment_id uuid) returns boolean language sql security definer set search_path = '' as $$
  with d as (update app.comments set deleted_at = now()
             where id = comment_id and deleted_at is null and (user_id = viewer or item_owner_id = viewer) returning 1)
  select exists (select 1 from d) $$;

-- ── tags (S11) and friends' records ──────────────────────────────────────────

-- After the owner's workout changed (the jobs worker runs it for a friend_record effect): tell each
-- tagged friend once, and tell friends who asked for it about new records, once per workout. A tag
-- the workout no longer names took its answer and notification with it (FK cascades).
create function app.social_after_workout(owner uuid, workout uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare w app.workouts; friend uuid; n uuid; out uuid[] := '{}';
begin
  select * into w from app.workouts where owner_id = owner and id = workout;
  if not found then return '[]'::jsonb; end if;
  for friend in select c.companion_id from app.workout_companions c where c.owner_id = owner and c.workout_id = workout loop
    continue when not app.social_friends(owner, friend);
    continue when exists (select 1 from app.notifications x where x.recipient_id = friend and x.kind = 'tag' and x.actor_id = owner and x.workout_id = workout);
    continue when exists (select 1 from app.companion_answers a where a.owner_id = owner and a.workout_id = workout and a.companion_id = friend);
    n := app.social_notify(friend, 'tag', owner, owner, null, workout, friend);
    out := out || n;
  end loop;
  if w.ended_at is not null and w.audience <> 'only_me'
     and exists (select 1 from app.workout_records r where r.owner_id = owner and r.workout_id = workout) then
    for friend in select case when f.user_a = owner then f.user_b else f.user_a end from app.friendships f where f.user_a = owner or f.user_b = owner loop
      continue when not coalesce((select p.push from app.notification_preferences p where p.owner_id = friend and p.kind = 'friend_record'), false);
      continue when not app.can_view(friend, owner, 'records');
      continue when exists (select 1 from app.notifications x where x.recipient_id = friend and x.kind = 'friend_record' and x.actor_id = owner and x.workout_id = workout);
      n := app.social_notify(friend, 'friend_record', owner, owner, null, workout, null);
      out := out || n;
    end loop;
  end if;
  return to_jsonb(out);
end $$;

-- The tagged friend's answer ("trained together").
create function app.social_answer_tag(viewer uuid, owner uuid, workout uuid, accept boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare n uuid;
begin
  if not exists (select 1 from app.workout_companions c where c.owner_id = owner and c.workout_id = workout and c.companion_id = viewer)
     or exists (select 1 from app.companion_answers a where a.owner_id = owner and a.workout_id = workout and a.companion_id = viewer)
     or app.social_blocked(viewer, owner) then
    return jsonb_build_object('result', 'not_found');
  end if;
  insert into app.companion_answers (owner_id, workout_id, companion_id, status) values (owner, workout, viewer, case when accept then 'accepted' else 'declined' end);
  if accept then n := app.social_notify(owner, 'tag_accept', viewer, owner, null, workout, null); end if;
  return jsonb_build_object('result', 'ok', 'notification', n);
end $$;

-- ── notifications ────────────────────────────────────────────────────────────

create function app.social_notifications_of(viewer uuid, lim jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'actor', app.social_card(viewer, n.actor_id, lim),
                 'item', case when n.share_id is not null then 'share.' || n.item_owner_id || '.' || n.share_id
                              when n.workout_id is not null then 'workout.' || n.item_owner_id || '.' || n.workout_id end,
                 'tagStatus', case when n.kind = 'tag' then coalesce((select a.status from app.companion_answers a
                                where a.owner_id = n.item_owner_id and a.workout_id = n.workout_id and a.companion_id = n.recipient_id), 'pending') end,
                 'at', n.created_at, 'read', n.read_at is not null) order by n.created_at desc)
               from (select * from app.notifications n
                     where n.recipient_id = viewer and not app.social_blocked(viewer, n.actor_id)
                     order by n.created_at desc limit (lim ->> 'notificationsPage')::int) n), '[]'::jsonb),
    'unread', (select count(*) from app.notifications n where n.recipient_id = viewer and n.read_at is null and not app.social_blocked(viewer, n.actor_id))) $$;

create function app.social_mark_read(viewer uuid, ids uuid[]) returns void language sql security definer set search_path = '' as $$
  update app.notifications set read_at = now() where recipient_id = viewer and read_at is null and (ids is null or id = any (ids)) $$;

-- Push targets for new notifications, read only: the push job sends them with no transaction open and
-- then marks them (social_mark_pushed), so a failed send marks nothing. Skips kinds the recipient
-- switched off (S15) and groups cheers and comments: one push per post per pushGroupMinutes.
create function app.social_due_pushes(ids uuid[], lim jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  with due as (
    select n.*, case when n.kind in ('cheer','comment') then n.recipient_id::text || '|' || coalesce(n.share_id, n.workout_id)::text else n.id::text end as push_group
    from app.notifications n
    where n.id = any (ids) and n.push_due
      and coalesce((select p.push from app.notification_preferences p where p.owner_id = n.recipient_id and p.kind = n.kind),
                   (select k.default_push from app.notification_kinds k where k.id = n.kind))
      and not (n.kind in ('cheer','comment') and exists (
        select 1 from app.notifications o
        where o.recipient_id = n.recipient_id and o.kind in ('cheer','comment')
          and o.share_id is not distinct from n.share_id and o.workout_id is not distinct from n.workout_id
          and o.pushed_at > now() - make_interval(mins => (lim ->> 'pushGroupMinutes')::int)))
  ),
  picked as (select distinct on (push_group) * from due order by push_group, created_at)
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'kind', p.kind,
      'item', case when p.share_id is not null then 'share.' || p.item_owner_id || '.' || p.share_id
                   when p.workout_id is not null then 'workout.' || p.item_owner_id || '.' || p.workout_id end,
      'actor', (select jsonb_build_object('username', a.username, 'displayName', a.display_name) from app.profiles a where a.owner_id = p.actor_id),
      'tokens', coalesce((select jsonb_agg(d.push_token) from app.devices d where d.owner_id = p.recipient_id and d.push_token is not null), '[]'::jsonb))), '[]'::jsonb)
  from picked p $$;

-- Marks these notifications pushed, once their push was sent (social_due_pushes picked them).
create function app.social_mark_pushed(ids uuid[]) returns void language sql security definer set search_path = '' as $$
  update app.notifications set pushed_at = now(), push_due = false where id = any (ids) and push_due $$;

-- ── reports ──────────────────────────────────────────────────────────────────

create function app.social_report(viewer uuid, target uuid, item_kind text, item_owner uuid, item uuid, comment uuid, p_reason text, p_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from app.accounts a where a.id = target and a.kind = 'person') then return false; end if;
  insert into app.reports (id, reporter_id, target_id, item_owner_id, share_id, workout_id, comment_id, reason, note)
  values (gen_random_uuid(), viewer, target,
          case when item is not null then item_owner end,
          case when item_kind = 'share' and exists (select 1 from app.shares s where s.owner_id = item_owner and s.id = item) then item end,
          case when item_kind = 'workout' and exists (select 1 from app.workouts w where w.owner_id = item_owner and w.id = item) then item end,
          (select c.id from app.comments c where c.id = comment), p_reason, p_note);
  return true;
end $$;

-- The admin queue (the API checks who is an admin).
create function app.social_admin_reports(p_status text, lim jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'reporter_id', r.reporter_id, 'target_id', r.target_id,
      'item_kind', case when r.share_id is not null then 'share' when r.workout_id is not null then 'workout' end,
      'item_owner', r.item_owner_id, 'item_id', coalesce(r.share_id, r.workout_id),
      'comment_id', r.comment_id, 'comment', (select c.body from app.comments c where c.id = r.comment_id),
      'reason', r.reason, 'note', r.note, 'status', r.status, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
  from (select * from app.reports where status = p_status order by created_at desc limit (lim ->> 'adminReportsPage')::int) r $$;

create function app.social_set_report_status(p_id uuid, p_status text) returns boolean language sql security definer set search_path = '' as $$
  with u as (update app.reports set status = p_status, reviewed_at = now() where id = p_id returning 1) select exists (select 1 from u) $$;

-- ── food reports (D-13) ─────────────────────────────────────────────────────

-- A user reports a value of a food revision they can see (a catalogue food or their own); we review
-- reports and fix the seed. Returns the report's id, or null when the food revision isn't theirs to see.
create function app.report_food(reporter uuid, p_food_owner uuid, p_food text, p_revision integer, p_nutrient text,
                                p_seen double precision, p_expected double precision, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare made uuid := gen_random_uuid();
begin
  if p_food_owner not in (reporter, '00000000-0000-0000-0000-0000000000ca'::uuid)
     or not exists (select 1 from app.food_revisions r where r.owner_id = p_food_owner and r.food_id = p_food and r.revision = p_revision) then
    return null;
  end if;
  insert into app.food_reports (owner_id, id, food_owner_id, food_id, revision, nutrient_id, value_seen, value_expected, note)
  values (reporter, made, p_food_owner, p_food, p_revision, p_nutrient, p_seen, p_expected, p_note);
  return made;
end $$;
revoke execute on function app.report_food(uuid, uuid, text, integer, text, double precision, double precision, text) from public;
grant execute on function app.report_food(uuid, uuid, text, integer, text, double precision, double precision, text) to swole_api;

-- Only the API's role calls these.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace s on s.oid = p.pronamespace
           where s.nspname = 'app' and p.proname like 'social\_%' loop
    execute format('revoke execute on function %s from public', f.sig);
    execute format('grant execute on function %s to swole_api', f.sig);
  end loop;
end $$;

-- Sync tables
alter table sync.state enable row level security;
create policy own on sync.state for select to swole_api using (owner_id = (select sync.uid()));
alter table sync.clients enable row level security;
create policy own on sync.clients for all to swole_api using (owner_id = (select sync.uid()) and (select sync.actor_kind()) = 'app')
  with check (owner_id = (select sync.uid()) and (select sync.actor_kind()) = 'app');
alter table sync.change_sets enable row level security;
-- A change set is read only by who may read its class (an agent never sees a health command's input,
-- output or notices without read:health, nor a private one); it is inserted only as the unit's own
-- change set, by its own actor; and the only updates are its own outcome and marking a change it undoes.
create policy own_read on sync.change_sets for select to swole_api using (owner_id = (select sync.uid()) and (select sync.may_read(read_class)));
create policy own_insert on sync.change_sets for insert to swole_api with check (
  owner_id = (select sync.uid()) and id = (select nullif(current_setting('swole.change_set', true), '')::uuid)
  and actor_kind = (select sync.actor_kind()) and actor_id = (select current_setting('swole.actor_id', true)));
create policy own_update on sync.change_sets for update to swole_api
  using (owner_id = (select sync.uid()) and (id = (select nullif(current_setting('swole.change_set', true), '')::uuid) or undone_by_id is null))
  with check (owner_id = (select sync.uid()) and (select nullif(current_setting('swole.change_set', true), '')::uuid) in (id, undone_by_id));
alter table sync.change_rows enable row level security;
create policy own_read on sync.change_rows for select to swole_api using (owner_id = (select sync.uid()) and (select sync.may_read(read_class)));
grant select on sync.state, sync.tables, sync.column_writers to swole_api;
grant select, insert, update on sync.clients to swole_api;
grant select, insert, update (output, notices, undoes_id, undone_by_id) on sync.change_sets to swole_api;
-- How many of the caller's change sets an undo of a group would take (committed, not undone, not an
-- undo), whatever the caller may read: an agent's undo of a group refuses when the group holds a
-- member it can't read, rather than undoing only the part it sees.
create function sync.group_undo_size(gid uuid) returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from sync.change_sets
  where owner_id = sync.uid() and group_id = gid and status = 'committed' and seq is not null
    and undone_by_id is null and undoes_id is null $$;
revoke execute on function sync.group_undo_size(uuid) from public;
grant execute on function sync.group_undo_size(uuid) to swole_api;
grant select on sync.change_rows to swole_api;
grant insert on private.jobs to swole_api;
grant usage on schema private to swole_api;

-- Jobs worker doors (cross-owner by nature). The retry policy lives here, whole: a claimed job is due
-- again after 30 s doubling to 8.5 h (in case the worker dies mid-job), and a job that fails its 12th
-- attempt is dead. Twelve attempts span about 17 hours: a push or a friend's record later than that is
-- stale, and a storage removal failing that long needs a person (a dead job keeps its last error).
create function private.claim_jobs(n integer) returns setof private.jobs language sql security definer set search_path = '' as $$
  update private.jobs j set attempts = attempts + 1, run_after = now() + make_interval(secs => 30 * power(2, least(attempts, 10)))
  where j.id in (select id from private.jobs where done_at is null and dead_at is null and run_after <= now() order by run_after limit n for update skip locked)
  returning j.* $$;
-- Records a claimed job's outcome; true when this failure was its last allowed attempt.
create function private.finish_job(p_id uuid, p_error text) returns boolean language sql security definer set search_path = '' as $$
  update private.jobs set done_at = case when p_error is null then now() end,
                          dead_at = case when p_error is not null and attempts >= 12 then now() end,
                          last_error = p_error
  where id = p_id returning dead_at is not null $$;
revoke execute on function private.claim_jobs(integer), private.finish_job(uuid, text) from public;
grant execute on function private.claim_jobs(integer), private.finish_job(uuid, text) to swole_api;

-- Retention: drops expired change sets (app after 90 days, agents and system after 2 years; their rows
-- cascade) and moves each owner's horizon. Returns how many change sets went (the worker repeats while
-- a batch comes back full).
create function sync.purge_expired(batch integer) returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with gone as (
    delete from sync.change_sets where (owner_id, id) in (
      select owner_id, id from sync.change_sets where keep_until < now() order by keep_until limit batch)
    returning owner_id, seq),
  horizon as (select owner_id, max(seq) as s from gone where seq is not null group by owner_id),
  moved as (update sync.state st set min_seq = greatest(st.min_seq, h.s) from horizon h where st.owner_id = h.owner_id)
  select count(*) into n from gone;
  return n;
end $$;
revoke execute on function sync.purge_expired(integer) from public;
grant execute on function sync.purge_expired(integer) to swole_api;

-- Account deletion (X-7, DPDP). Called by POST /v1/account/delete after sync.begin as the app, with no
-- change set: it takes its own counter locks. The purge flag stops every logging trigger, so the cascade
-- writes no change log and no images survive.
create function app.delete_account() returns void language plpgsql security definer set search_path = '' as $$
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
    (uid, 'delete_storage', jsonb_build_object('bucket', 'body-photos', 'prefix', uid::text || '/'));
  -- Owned rows first, children before parents (registry rank, descending): one cascade from accounts
  -- checks a no-action reference (a workout's exercise) before the other cascade path has removed the
  -- row that holds it, and fails. (Not in the build spec, whose single delete failed on a workout of an own exercise.)
  for t in select name from sync.tables order by rank desc loop
    execute format('delete from app.%I where owner_id = $1', t) using uid;
  end loop;
  delete from app.accounts where id = uid;                    -- cascades the social, grant and sync rows
end $$;
revoke execute on function app.delete_account() from public;
grant execute on function app.delete_account() to swole_api;

-- ════════════════════════════════════════════════════════════════════════════
-- 18. Supabase glue: auth link, sign-up, storage, realtime
-- ════════════════════════════════════════════════════════════════════════════
alter table app.accounts add constraint accounts_auth_user
  foreign key (id) references auth.users (id) on delete cascade not valid;   -- not valid: the catalogue account has no auth user
-- (a person row is always inserted by the sign-up trigger below, so every person account has its auth user)

create function app.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('swole.purging', 'on', true);            -- sign-up rows are the starting state: not a command, not logged
  insert into app.accounts (id, kind) values (new.id, 'person');
  insert into sync.state (owner_id) values (new.id);
  insert into app.profiles (owner_id, display_name, provider_avatar_url)
  values (new.id, left(nullif(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), ''), 40),
          coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture'));
  insert into app.privacy_settings (owner_id) values (new.id);
  insert into app.privacy_audiences (owner_id, privacy_kind, audience) select new.id, id, default_audience from app.privacy_kinds;
  insert into app.notification_preferences (owner_id, kind, push) select new.id, id, default_push from app.notification_kinds;
  insert into app.lifestyle_settings (owner_id) values (new.id);
  insert into app.data_sources (owner_id, id, kind, package_name, label) values
    (new.id, gen_random_uuid(), 'manual', null, 'Entered by hand');
  perform set_config('swole.purging', 'off', true);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function app.handle_new_user();

-- Storage: avatars (exists today) and the private body-photos bucket; own folder only, first-party only.
insert into storage.buckets (id, name, public) values ('body-photos', 'body-photos', false) on conflict (id) do nothing;
create policy "body-photos: own, first party" on storage.objects for all to authenticated
  using (bucket_id = 'body-photos' and (storage.foldername(name))[1] = (select auth.uid())::text and coalesce((select auth.jwt()) ->> 'client_id', '') = '')
  with check (bucket_id = 'body-photos' and (storage.foldername(name))[1] = (select auth.uid())::text and coalesce((select auth.jwt()) ->> 'client_id', '') = '');
-- avatars and exercise-images: carried over from the squashed migrations (20261212183545_profile_onboarding,
-- 20261214155904_agent_tokens_profile_read_only, 20261215012640_catalog_vectors_images). The restrictive
-- policies called public.is_first_party(), which went with the squash; they inline the same test.
-- Profile pictures: public bucket served by public URL; each upload goes to a new random path
-- (<uid>/<uuid>.jpg) so caches never serve a stale picture. Writes only inside the caller's own folder;
-- SELECT is needed for remove()/upsert.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy "avatars: read own folder" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));
create policy "avatars: upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));
create policy "avatars: update own folder" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'))
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));
create policy "avatars: delete own folder" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));
-- Agents (OAuth clients) may not touch the avatar files; the phone's own session is unaffected.
create policy "avatars: agents read only through the API" on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'avatars' or coalesce((select auth.jwt()) ->> 'client_id', '') = '');
create policy "avatars: agents upload only through the API" on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'avatars' or coalesce((select auth.jwt()) ->> 'client_id', '') = '');
create policy "avatars: agents change only through the API" on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'avatars' or coalesce((select auth.jwt()) ->> 'client_id', '') = '')
  with check (bucket_id <> 'avatars' or coalesce((select auth.jwt()) ->> 'client_id', '') = '');
create policy "avatars: agents delete only through the API" on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'avatars' or coalesce((select auth.jwt()) ->> 'client_id', '') = '');
-- Catalogue photos: public read by URL. No upload policy: only the mirror script (scripts/catalog/images.ts)
-- writes, with the deploy's own credentials.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exercise-images', 'exercise-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Realtime: a signed-in first-party user may receive only their own topic (ADR 0030, unchanged).
create policy "realtime: own topic" on realtime.messages for select to authenticated
  using (realtime.topic() = 'user:' || (select auth.uid())::text and coalesce((select auth.jwt()) ->> 'client_id', '') = '');
-- ════════════════════════════════════════════════════════════════════════════
-- 19. Accounts for auth users that existed before this baseline (dev project: the owner's test logins).
--     Same rows the sign-up trigger makes; everyone onboards again (onboarding now needs a first weigh-in).
-- ════════════════════════════════════════════════════════════════════════════
do $$
begin
  perform set_config('swole.purging', 'on', true);
  insert into app.accounts (id, kind) select id, 'person' from auth.users on conflict do nothing;
  insert into sync.state (owner_id) select id from auth.users on conflict do nothing;
  insert into app.profiles (owner_id, display_name, provider_avatar_url)
    select id, left(nullif(coalesce(raw_user_meta_data ->> 'full_name', raw_user_meta_data ->> 'name'), ''), 40),
           coalesce(raw_user_meta_data ->> 'avatar_url', raw_user_meta_data ->> 'picture')
    from auth.users on conflict do nothing;
  insert into app.privacy_settings (owner_id) select id from auth.users on conflict do nothing;
  insert into app.lifestyle_settings (owner_id) select id from auth.users on conflict do nothing;
  insert into app.data_sources (owner_id, id, kind, package_name, label)
    select id, gen_random_uuid(), 'manual', null, 'Entered by hand' from auth.users on conflict do nothing;
  -- privacy_audiences and notification_preferences: filled by the lookup seed's last step
  -- (insert … select from privacy_settings × privacy_kinds on conflict do nothing), since lookups load after migrations.
end $$;
