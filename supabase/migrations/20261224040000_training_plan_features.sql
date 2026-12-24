-- Sets that count (ADR 0068), progression rules (ADR 0069), supersets (ADR 0070), voice timers (ADR 0071).

-- ── which sets count: a row only where the user chose other than the type's own default ──
create table app.set_type_counts (
  owner_id uuid not null references app.profiles on delete cascade,
  set_type_id text not null references app.set_types check (set_type_id in ('warmup','drop','failure','cooldown')),   -- working and one-side sets always count
  counts boolean not null,
  seq bigint not null default 0,
  primary key (owner_id, set_type_id));

-- ── supersets: exercises of one plan with the same superset_id; each of their sets has its place in the group ──
alter table app.template_exercises add column superset_id uuid;
alter table app.workout_exercises add column superset_id uuid;
alter table app.template_sets add column superset_position text collate "C" check (superset_position ~ '^[0-9A-Za-z]+$');
alter table app.workout_sets add column superset_position text collate "C" check (superset_position ~ '^[0-9A-Za-z]+$');

-- ── progression: one rule per exercise, a part of "my settings for this exercise" ──
-- What the rule did when it filled this exercise in; null = no rule did.
alter table app.workout_exercises add column progression text check (progression in ('start','heavier','more','same','lighter','top'));

create table app.exercise_progressions (
  owner_id uuid not null, exercise_id text not null,
  climb_metric_id text not null references app.metrics check (climb_metric_id in ('reps','duration','distance','calories','level','height','speed')),
  climb_from double precision not null check (climb_from > 0 and climb_from <= 100000000),
  climb_to double precision check (climb_to <= 100000000),       -- null = no top
  climb_step double precision not null check (climb_step > 0 and climb_step <= 100000000),
  load_step_kg double precision check (load_step_kg > 0 and load_step_kg <= 500),   -- null = the weight never changes by itself
  miss_limit smallint check (miss_limit between 1 and 10),
  deload_percent smallint check (deload_percent between 1 and 50),
  seq bigint not null default 0,
  primary key (owner_id, exercise_id),
  check (climb_to is null or climb_to >= climb_from),
  check (load_step_kg is null or climb_to is not null),        -- weight goes up at the top of the range
  check ((miss_limit is null) = (deload_percent is null)),
  foreign key (owner_id, exercise_id) references app.exercise_preferences on delete cascade);

create table app.exercise_progression_sets (                   -- the sets the rule sets up; none = the template's
  owner_id uuid not null, exercise_id text not null, position smallint not null check (position between 0 and 19),
  set_type_id text not null references app.set_types,
  load_percent smallint check (load_percent between 5 and 100),  -- of the working weight; null = the rule's own target
  climb double precision check (climb > 0 and climb <= 100000000),
  rest_s integer check (rest_s between 0 and 3600),
  seq bigint not null default 0,
  primary key (owner_id, exercise_id, position),
  check (set_type_id in ('warmup','drop','cooldown') or (load_percent is null and climb is null)),
  foreign key (owner_id, exercise_id) references app.exercise_progressions on delete cascade);

-- ── timers: how long, up or down, and when to speak ──
create table app.timer_presets (                               -- root
  owner_id uuid not null references app.accounts on delete cascade, id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  direction text not null check (direction in ('up','down')),
  duration_s integer check (duration_s between 1 and 7200),    -- down: its length; up: the goal, null = none
  lead_s smallint not null default 0 check (lead_s between 0 and 60),
  every_s smallint check (every_s between 5 and 600),          -- says the time every so often
  countdown_s smallint not null default 0 check (countdown_s between 0 and 10),   -- says the last seconds one by one
  created_at timestamptz not null, updated_at timestamptz not null,
  seq bigint not null default 0, version bigint not null default 0,
  primary key (owner_id, id),
  check (direction = 'up' or duration_s is not null));

create table app.timer_checkpoints (
  owner_id uuid not null, timer_id uuid not null,
  at_s smallint not null check (at_s between 1 and 7200),      -- up: time done; down: time left
  say text not null default '' check (say = btrim(say) and char_length(say) <= 60),   -- added after the time
  seq bigint not null default 0,
  primary key (owner_id, timer_id, at_s),
  foreign key (owner_id, timer_id) references app.timer_presets on delete cascade);

create table app.exercise_timers (                             -- the timer an exercise's sets are timed with
  owner_id uuid not null, exercise_id text not null, timer_id uuid not null,
  seq bigint not null default 0,
  primary key (owner_id, exercise_id),
  foreign key (owner_id, exercise_id) references app.exercise_preferences on delete cascade,
  foreign key (owner_id, timer_id) references app.timer_presets on delete cascade);
create index exercise_timers_timer on app.exercise_timers (owner_id, timer_id);

-- BEGIN GENERATED registry (npm run db:registry from packages/shared/src/db/registry.ts)
insert into sync.tables (name, rank, root, root_fk, root_key, root_key_type, key_cols, read_class, write_scope, delete_mode, holds_catalogue) values
  ('exercise_progressions', 70, 'exercise_preferences', 'exercise_id', 'exercise_id', 'text', array['owner_id','exercise_id'], 'training', 'write:exercises', 'hard', false),
  ('exercise_progression_sets', 71, 'exercise_preferences', 'exercise_id', 'exercise_id', 'text', array['owner_id','exercise_id','position'], 'training', 'write:exercises', 'hard', false),
  ('timer_presets', 72, null, null, null, null, array['owner_id','id'], 'training', 'write:workouts', 'hard', false),
  ('timer_checkpoints', 73, 'timer_presets', 'timer_id', 'id', 'uuid', array['owner_id','timer_id','at_s'], 'training', 'write:workouts', 'hard', false),
  ('exercise_timers', 74, 'exercise_preferences', 'exercise_id', 'exercise_id', 'text', array['owner_id','exercise_id'], 'training', 'write:exercises', 'hard', false),
  ('set_type_counts', 75, 'profiles', null, null, 'uuid', array['owner_id','set_type_id'], 'training', null, 'hard', false);
select sync.register(name) from sync.tables where name in ('exercise_progressions', 'exercise_progression_sets', 'timer_presets', 'timer_checkpoints', 'exercise_timers', 'set_type_counts') order by rank;
-- END GENERATED registry

-- A friend reads a workout's totals by its owner's rule, so the copy's rows carry it.
create or replace function app.social_workout_rows(owner uuid, workout uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'workouts', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workouts t where t.owner_id = owner and t.id = workout),
    'workout_exercises', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workout_exercises t where t.owner_id = owner and t.workout_id = workout),
    'workout_exercise_metrics', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workout_exercise_metrics t where t.owner_id = owner and t.workout_id = workout),
    'workout_exercise_set_types', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workout_exercise_set_types t where t.owner_id = owner and t.workout_id = workout),
    'workout_sets', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workout_sets t where t.owner_id = owner and t.workout_id = workout),
    'workout_records', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workout_records t where t.owner_id = owner and t.workout_id = workout),
    'workout_companions', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.workout_companions t where t.owner_id = owner and t.workout_id = workout),
    'set_type_counts', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app.set_type_counts t where t.owner_id = owner)) $$;
