/**
 * The table registry (ADR 0047, build spec §10.1): one entry per table in schema `app`.
 *
 * Owned tables (`kind: 'owned'`) carry the metadata every generic path reads: rank (FK-topological
 * order for apply, snapshot, undo and export), the aggregate root and how a child names it, the key,
 * the read class RLS and the change log use, the agent write scope, the delete mode, columns only
 * some actor kinds may set, the date column ranges read by, and indexes only the phone needs.
 * `npm run db:registry` writes the GENERATED registry block of the baseline (`sync.tables`,
 * `sync.column_writers`, `sync.register`) and `SCOPE_OF_TABLE` from it.
 *
 * Server-owned, catalogue-only and lookup tables are listed too, so a test proves every table in
 * `app` is classified. Structure (columns, types, checks, FKs) is never written here: it is the
 * baseline DDL, introspected into `schema.gen.ts` by `npm run db:gen`.
 */
import type { WriteScope } from '../commands/define.ts';

export type ReadClass = 'training' | 'health' | 'private';
export type DeleteMode = 'hard' | 'archive' | 'never';
export type ActorKind = 'app' | 'agent' | 'system';
export type RootKeyType = 'uuid' | 'text' | 'date';

export interface OwnedTable {
  kind: 'owned';
  name: string;
  rank: number;
  /** The aggregate root this child belongs to; absent for a root. */
  root?: string;
  /** Column in this table holding the root's id; null when the root is keyed by the owner alone. */
  rootFk?: string | null;
  /** The root's id column (null when keyed by the owner alone). */
  rootKey?: string | null;
  rootKeyType?: RootKeyType;
  /** Primary key, owner_id first. */
  key: readonly string[];
  readClass: ReadClass;
  /** The agent scope that may write it; null = no agent ever writes it. */
  writeScope: WriteScope | null;
  deleteMode: DeleteMode;
  /** Also holds catalogue-account rows (exercises, foods and their children). */
  holdsCatalogue?: boolean;
  /** Columns only these actor kinds may set (guarded by `sync.guard_columns`). */
  writers?: Readonly<Record<string, readonly ActorKind[]>>;
  /** The column range reads go by (Tx.range). */
  dateColumn?: string;
  /** The migration that made it, for a table newer than the baseline (which is frozen once deployed): its registry rows are generated there. */
  migration?: string;
  /** Indexes only the phone mirror adds, beyond the server's own (column lists, owner_id left out). */
  phoneIndexes?: readonly (readonly string[])[];
}

export interface OtherTable {
  kind: 'server' | 'catalogue' | 'lookup';
  name: string;
}

export type TableDef = OwnedTable | OtherTable;

type RootOpts = Omit<OwnedTable, 'kind' | 'name' | 'rank' | 'root' | 'rootFk' | 'rootKey' | 'rootKeyType'>;
type ChildOpts = Omit<OwnedTable, 'kind' | 'name' | 'rank' | 'root'>;

const root = (name: string, rank: number, o: RootOpts): OwnedTable => ({ kind: 'owned', name, rank, ...o });
const child = (name: string, rank: number, of: string, o: ChildOpts): OwnedTable => ({ kind: 'owned', name, rank, root: of, ...o });
/** A child of a root keyed by the owner alone (profiles, settings). */
const ownerChild = (name: string, rank: number, of: string, o: Omit<ChildOpts, 'rootFk' | 'rootKey' | 'rootKeyType'>): OwnedTable =>
  child(name, rank, of, { rootFk: null, rootKey: null, rootKeyType: 'uuid', ...o });
const other = (kind: OtherTable['kind'], ...names: string[]): OtherTable[] => names.map((name) => ({ kind, name }));

const OI = ['owner_id', 'id'] as const;
const uuidChild = (fk: string) => ({ rootFk: fk, rootKey: 'id', rootKeyType: 'uuid' as const });
const textChild = (fk: string) => ({ rootFk: fk, rootKey: 'id', rootKeyType: 'text' as const });

const BODY_MEASUREMENTS_MIGRATION = '20261225100000_body_measurements.sql';
const WORKOUT_MEDIA_MIGRATION = '20261227130000_workout_media.sql';
const TRAINING_PLAN = '20261224040000_training_plan_features.sql';

export const REGISTRY: readonly TableDef[] = [
  // ── profile and settings ──
  root('profiles', 1, { key: ['owner_id'], readClass: 'training', writeScope: null, deleteMode: 'never' }),
  ownerChild('unit_preferences', 2, 'profiles', { key: ['owner_id', 'quantity_id'], readClass: 'training', writeScope: null, deleteMode: 'hard' }),
  root('privacy_settings', 3, { key: ['owner_id'], readClass: 'training', writeScope: null, deleteMode: 'never' }),
  ownerChild('privacy_audiences', 4, 'privacy_settings', { key: ['owner_id', 'privacy_kind'], readClass: 'training', writeScope: null, deleteMode: 'hard' }),
  ownerChild('notification_preferences', 5, 'privacy_settings', { key: ['owner_id', 'kind'], readClass: 'training', writeScope: null, deleteMode: 'hard' }),
  root('consents', 6, { key: OI, readClass: 'health', writeScope: null, deleteMode: 'never' }),
  root('data_sources', 7, { key: OI, readClass: 'health', writeScope: null, deleteMode: 'never' }),
  root('lifestyle_settings', 8, { key: ['owner_id'], readClass: 'health', writeScope: null, deleteMode: 'never' }),
  ownerChild('work_days', 9, 'lifestyle_settings', { key: ['owner_id', 'weekday'], readClass: 'health', writeScope: null, deleteMode: 'hard' }),
  ownerChild('tracked_measurements', 10, 'lifestyle_settings', { key: ['owner_id', 'kind_id', 'side', 'pose'], readClass: 'health', writeScope: null, deleteMode: 'hard', migration: BODY_MEASUREMENTS_MIGRATION }),
  ownerChild('source_preferences', 11, 'lifestyle_settings', { key: ['owner_id', 'data_kind'], readClass: 'health', writeScope: null, deleteMode: 'hard' }),
  ownerChild('reminder_settings', 12, 'lifestyle_settings', { key: ['owner_id', 'kind'], readClass: 'health', writeScope: null, deleteMode: 'hard' }),
  root('meal_slots', 13, { key: OI, readClass: 'health', writeScope: 'write:diet', deleteMode: 'archive' }),
  root('body_measurements', 14, { key: OI, readClass: 'health', writeScope: 'write:body', deleteMode: 'hard', dateColumn: 'day', migration: BODY_MEASUREMENTS_MIGRATION }),
  // ── exercises ──
  root('exercises', 15, { key: OI, readClass: 'training', writeScope: 'write:exercises', deleteMode: 'archive', holdsCatalogue: true }),
  child('exercise_aliases', 16, 'exercises', { ...textChild('exercise_id'), key: ['owner_id', 'exercise_id', 'alias'], readClass: 'training', writeScope: 'write:exercises', deleteMode: 'hard', holdsCatalogue: true }),
  child('exercise_muscles', 17, 'exercises', { ...textChild('exercise_id'), key: ['owner_id', 'exercise_id', 'muscle_id'], readClass: 'training', writeScope: 'write:exercises', deleteMode: 'hard', holdsCatalogue: true }),
  child('exercise_category_links', 18, 'exercises', { ...textChild('exercise_id'), key: ['owner_id', 'exercise_id', 'category_id'], readClass: 'training', writeScope: 'write:exercises', deleteMode: 'hard', holdsCatalogue: true }),
  child('exercise_equipment', 19, 'exercises', { ...textChild('exercise_id'), key: ['owner_id', 'exercise_id', 'equipment_id'], readClass: 'training', writeScope: 'write:exercises', deleteMode: 'hard', holdsCatalogue: true }),
  child('exercise_metrics', 20, 'exercises', { ...textChild('exercise_id'), key: ['owner_id', 'exercise_id', 'metric_id'], readClass: 'training', writeScope: 'write:exercises', deleteMode: 'hard', holdsCatalogue: true }),
  child('exercise_set_types', 21, 'exercises', { ...textChild('exercise_id'), key: ['owner_id', 'exercise_id', 'set_type_id'], readClass: 'training', writeScope: 'write:exercises', deleteMode: 'hard', holdsCatalogue: true }),
  root('exercise_preferences', 22, { key: ['owner_id', 'exercise_id'], readClass: 'training', writeScope: 'write:exercises', deleteMode: 'hard' }),
  child('exercise_preference_units', 23, 'exercise_preferences', { rootFk: 'exercise_id', rootKey: 'exercise_id', rootKeyType: 'text', key: ['owner_id', 'exercise_id', 'metric_id'], readClass: 'training', writeScope: 'write:exercises', deleteMode: 'hard' }),
  // ── templates ──
  root('templates', 24, { key: OI, readClass: 'training', writeScope: 'write:templates', deleteMode: 'archive' }),
  child('template_exercises', 25, 'templates', { ...uuidChild('template_id'), key: OI, readClass: 'training', writeScope: 'write:templates', deleteMode: 'hard' }),
  child('template_exercise_metrics', 26, 'templates', { ...uuidChild('template_id'), key: ['owner_id', 'template_exercise_id', 'metric_id'], readClass: 'training', writeScope: 'write:templates', deleteMode: 'hard' }),
  child('template_exercise_set_types', 27, 'templates', { ...uuidChild('template_id'), key: ['owner_id', 'template_exercise_id', 'set_type_id'], readClass: 'training', writeScope: 'write:templates', deleteMode: 'hard' }),
  child('template_sets', 28, 'templates', { ...uuidChild('template_id'), key: OI, readClass: 'training', writeScope: 'write:templates', deleteMode: 'hard' }),
  // ── routines ──
  root('routines', 29, { key: OI, readClass: 'training', writeScope: 'write:routines', deleteMode: 'archive' }),
  child('routine_weekly_days', 30, 'routines', { ...uuidChild('routine_id'), key: ['owner_id', 'routine_id', 'weekday'], readClass: 'training', writeScope: 'write:routines', deleteMode: 'hard' }),
  child('routine_rotation_days', 31, 'routines', { ...uuidChild('routine_id'), key: ['owner_id', 'routine_id', 'weekday'], readClass: 'training', writeScope: 'write:routines', deleteMode: 'hard' }),
  child('routine_rotation_steps', 32, 'routines', { ...uuidChild('routine_id'), key: ['owner_id', 'routine_id', 'step'], readClass: 'training', writeScope: 'write:routines', deleteMode: 'hard' }),
  child('routine_history', 33, 'routines', { ...uuidChild('routine_id'), key: ['owner_id', 'routine_id', 'ordinal'], readClass: 'training', writeScope: 'write:routines', deleteMode: 'hard' }),
  // ── workouts ──
  root('workouts', 34, { key: OI, readClass: 'training', writeScope: 'write:workouts', deleteMode: 'hard', dateColumn: 'day', phoneIndexes: [['started_at']] }),
  child('workout_exercises', 35, 'workouts', { ...uuidChild('workout_id'), key: OI, readClass: 'training', writeScope: 'write:workouts', deleteMode: 'hard' }),
  child('workout_exercise_metrics', 36, 'workouts', { ...uuidChild('workout_id'), key: ['owner_id', 'workout_exercise_id', 'metric_id'], readClass: 'training', writeScope: 'write:workouts', deleteMode: 'hard' }),
  child('workout_exercise_set_types', 37, 'workouts', { ...uuidChild('workout_id'), key: ['owner_id', 'workout_exercise_id', 'set_type_id'], readClass: 'training', writeScope: 'write:workouts', deleteMode: 'hard' }),
  child('workout_sets', 38, 'workouts', { ...uuidChild('workout_id'), key: OI, readClass: 'training', writeScope: 'write:workouts', deleteMode: 'hard', phoneIndexes: [['workout_exercise_id', 'position', 'id']] }),
  child('workout_records', 39, 'workouts', { ...uuidChild('workout_id'), key: OI, readClass: 'training', writeScope: 'write:workouts', deleteMode: 'hard' }),
  child('workout_companions', 40, 'workouts', { ...uuidChild('workout_id'), key: ['owner_id', 'workout_id', 'companion_id'], readClass: 'training', writeScope: 'write:workouts', deleteMode: 'hard' }),
  root('shares', 41, { key: OI, readClass: 'training', writeScope: null, deleteMode: 'archive' }),
  // ── diet ──
  root('foods', 42, { key: OI, readClass: 'health', writeScope: 'write:diet', deleteMode: 'archive', holdsCatalogue: true }),
  child('food_revisions', 43, 'foods', { ...textChild('food_id'), key: ['owner_id', 'food_id', 'revision'], readClass: 'health', writeScope: 'write:diet', deleteMode: 'never', holdsCatalogue: true }),
  child('recipe_ingredients', 44, 'foods', { ...textChild('food_id'), key: ['owner_id', 'food_id', 'revision', 'position'], readClass: 'health', writeScope: 'write:diet', deleteMode: 'never', holdsCatalogue: true }),
  child('food_portions', 45, 'foods', { ...textChild('food_id'), key: ['owner_id', 'food_id', 'id'], readClass: 'health', writeScope: 'write:diet', deleteMode: 'hard', holdsCatalogue: true }),
  root('saved_meals', 46, { key: OI, readClass: 'health', writeScope: 'write:diet', deleteMode: 'archive' }),
  child('saved_meal_items', 47, 'saved_meals', { ...uuidChild('saved_meal_id'), key: ['owner_id', 'saved_meal_id', 'position'], readClass: 'health', writeScope: 'write:diet', deleteMode: 'hard' }),
  root('daily_stacks', 48, { key: OI, readClass: 'health', writeScope: 'write:diet', deleteMode: 'archive' }),
  child('daily_stack_items', 49, 'daily_stacks', { ...uuidChild('stack_id'), key: ['owner_id', 'stack_id', 'position'], readClass: 'health', writeScope: 'write:diet', deleteMode: 'hard' }),
  root('food_entries', 50, { key: OI, readClass: 'health', writeScope: 'write:diet', deleteMode: 'hard', dateColumn: 'day' }),
  child('food_entry_quick_values', 51, 'food_entries', { ...uuidChild('entry_id'), key: ['owner_id', 'entry_id'], readClass: 'health', writeScope: 'write:diet', deleteMode: 'hard' }),
  root('nutrition_plans', 52, {
    key: OI,
    readClass: 'health',
    writeScope: 'write:diet',
    deleteMode: 'hard',
    dateColumn: 'effective_from',
    writers: { confirmed_at: ['app'], confirmed_energy_floor_j: ['app'], confirmed_loss_kg_per_week: ['app'] },
  }),
  child('nutrition_plan_targets', 53, 'nutrition_plans', { ...uuidChild('plan_id'), key: ['owner_id', 'plan_id', 'day_kind'], readClass: 'health', writeScope: 'write:diet', deleteMode: 'hard' }),
  child('nutrition_plan_pinned_nutrients', 54, 'nutrition_plans', { ...uuidChild('plan_id'), key: ['owner_id', 'plan_id', 'nutrient_id'], readClass: 'health', writeScope: 'write:diet', deleteMode: 'hard' }),
  root('day_statuses', 55, { key: ['owner_id', 'day'], readClass: 'health', writeScope: 'write:diet', deleteMode: 'hard', dateColumn: 'day' }),
  root('water_entries', 56, { key: OI, readClass: 'health', writeScope: 'write:diet', deleteMode: 'hard', dateColumn: 'day' }),
  // ── body ──
  root('body_fat_readings', 57, { key: OI, readClass: 'health', writeScope: 'write:body', deleteMode: 'hard', dateColumn: 'day' }),
  root('body_composition_readings', 58, { key: OI, readClass: 'health', writeScope: null, deleteMode: 'hard', dateColumn: 'day' }),
  root('cycle_markers', 60, { key: OI, readClass: 'private', writeScope: null, deleteMode: 'hard', dateColumn: 'day' }),
  root('body_photos', 61, { key: OI, readClass: 'private', writeScope: null, deleteMode: 'hard', dateColumn: 'day' }),
  // ── sleep and steps ──
  root('sleep_sessions', 62, { key: OI, readClass: 'health', writeScope: 'write:sleep', deleteMode: 'hard', dateColumn: 'day' }),
  child('sleep_segments', 63, 'sleep_sessions', { ...uuidChild('session_id'), key: ['owner_id', 'session_id', 'start_at'], readClass: 'health', writeScope: 'write:sleep', deleteMode: 'hard' }),
  child('sleep_session_vitals', 64, 'sleep_sessions', { ...uuidChild('session_id'), key: ['owner_id', 'session_id', 'vital_id'], readClass: 'health', writeScope: 'write:sleep', deleteMode: 'hard' }),
  child('sleep_session_tags', 65, 'sleep_sessions', { ...uuidChild('session_id'), key: ['owner_id', 'session_id', 'tag_id'], readClass: 'health', writeScope: 'write:sleep', deleteMode: 'hard' }),
  root('sleep_checkins', 66, { key: ['owner_id', 'day'], readClass: 'health', writeScope: 'write:sleep', deleteMode: 'hard', dateColumn: 'day' }),
  child('sleep_checkin_tags', 67, 'sleep_checkins', { rootFk: 'day', rootKey: 'day', rootKeyType: 'date', key: ['owner_id', 'day', 'tag_id'], readClass: 'health', writeScope: 'write:sleep', deleteMode: 'hard' }),
  root('step_counts', 68, { key: ['owner_id', 'day', 'source_id'], readClass: 'health', writeScope: null, deleteMode: 'hard', dateColumn: 'day' }),
  // ── photo key ──
  root('photo_keys', 69, { key: ['owner_id'], readClass: 'private', writeScope: null, deleteMode: 'never' }),

  // ── added since the baseline (ranks go on from the last one: an owned table's parents come first) ──
  child('exercise_progressions', 70, 'exercise_preferences', { rootFk: 'exercise_id', rootKey: 'exercise_id', rootKeyType: 'text', key: ['owner_id', 'exercise_id'], readClass: 'training', writeScope: 'write:exercises', deleteMode: 'hard', migration: TRAINING_PLAN }),
  child('exercise_progression_sets', 71, 'exercise_preferences', { rootFk: 'exercise_id', rootKey: 'exercise_id', rootKeyType: 'text', key: ['owner_id', 'exercise_id', 'position'], readClass: 'training', writeScope: 'write:exercises', deleteMode: 'hard', migration: TRAINING_PLAN }),
  root('timer_presets', 72, { key: OI, readClass: 'training', writeScope: 'write:workouts', deleteMode: 'hard', migration: TRAINING_PLAN }),
  child('timer_checkpoints', 73, 'timer_presets', { ...uuidChild('timer_id'), key: ['owner_id', 'timer_id', 'at_s'], readClass: 'training', writeScope: 'write:workouts', deleteMode: 'hard', migration: TRAINING_PLAN }),
  child('exercise_timers', 74, 'exercise_preferences', { rootFk: 'exercise_id', rootKey: 'exercise_id', rootKeyType: 'text', key: ['owner_id', 'exercise_id'], readClass: 'training', writeScope: 'write:exercises', deleteMode: 'hard', migration: TRAINING_PLAN }),
  ownerChild('set_type_counts', 75, 'profiles', { key: ['owner_id', 'set_type_id'], readClass: 'training', writeScope: null, deleteMode: 'hard', migration: TRAINING_PLAN }),
  root('workout_media', 76, { key: OI, readClass: 'training', writeScope: null, deleteMode: 'hard', migration: WORKOUT_MEDIA_MIGRATION, phoneIndexes: [['workout_id', 'created_at']] }),

  // ── server-owned: written by API routes and app.social_* security-definer functions; never mirrored ──
  ...other(
    'server',
    'accounts',
    'devices',
    'friend_requests',
    'friendships',
    'friend_mutes',
    'blocks',
    'companion_answers',
    'cheers',
    'comments',
    'reports',
    'notifications',
    'access_grants',
    'access_grant_scopes',
    'food_reports',
    'swolegpt_links',
    'swolegpt_imports',
    'swolegpt_records',
  ),
  // ── catalogue-only: public reference data written by seeds ──
  ...other('catalogue', 'catalog_releases', 'food_aliases', 'exercise_search_vectors', 'food_search_vectors'),
  // ── lookups: vocabularies seeded from packages/shared by `npm run db:lookups` ──
  ...other(
    'lookup',
    'quantities',
    'units',
    'metrics',
    'set_types',
    'equipment',
    'exercise_categories',
    'movement_patterns',
    'muscles',
    'perf_metrics',
    'agent_scopes',
    'audiences',
    'privacy_kinds',
    'privacy_kind_audiences',
    'audience_rules',
    'notification_kinds',
    'nutrients',
    'nutrient_references',
    'household_measures',
    'food_sources',
    'entry_origins',
    'diet_types',
    'body_fat_methods',
    'composition_kinds',
    'measurement_kinds',
    'photo_poses',
    'sleep_stages',
    'sleep_vitals',
    'sleep_tags',
    'data_kinds',
    'reminder_kinds',
    'cycle_flows',
  ),
];

/**
 * Tables the baseline made and a later migration dropped: only the baseline's generated registry rows still
 * name them (it is frozen once deployed). `replacedBy` is that migration (it removes their registry rows).
 */
export const DROPPED_TABLES: readonly (OwnedTable & { replacedBy: string })[] = [
  { ...ownerChild('tracked_sites', 10, 'lifestyle_settings', { key: ['owner_id', 'site_id', 'side', 'pose'], readClass: 'health', writeScope: null, deleteMode: 'hard' }), replacedBy: BODY_MEASUREMENTS_MIGRATION },
  { ...root('weigh_ins', 14, { key: OI, readClass: 'health', writeScope: 'write:body', deleteMode: 'hard' }), replacedBy: BODY_MEASUREMENTS_MIGRATION },
  { ...root('circumference_readings', 59, { key: OI, readClass: 'health', writeScope: 'write:body', deleteMode: 'hard' }), replacedBy: BODY_MEASUREMENTS_MIGRATION },
];

/** Owned (registered, synced) tables in rank order. */
export const OWNED_TABLES: readonly OwnedTable[] = REGISTRY.filter((t): t is OwnedTable => t.kind === 'owned').sort((a, b) => a.rank - b.rank);
export const ownedTable = (name: string): OwnedTable | undefined => OWNED_TABLES.find((t) => t.name === name);
export const tablesOfKind = (kind: TableDef['kind']): string[] => REGISTRY.filter((t) => t.kind === kind).map((t) => t.name);

/** The catalogue account: owner of catalogue exercises (`cat-…`) and foods (`f-…`). */
export const CATALOGUE_ACCOUNT = '00000000-0000-0000-0000-0000000000ca';
