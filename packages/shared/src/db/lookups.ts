/**
 * The rows of every lookup table, computed from the TS vocabularies (build spec §3). `npm run
 * db:lookups` renders them as the idempotent seed; the structure tests compare the database with
 * them. `nutrient_references` is read from data/nutrition/references by the generator.
 */
import { BODY_FAT_METHODS, COMPOSITION_KINDS, CYCLE_FLOWS, MEASUREMENT_SITES, PHOTO_POSES } from '../body.ts';
import { AGENT_SCOPES, READ_SCOPES, SCOPE_REQUIRES } from '../commands/define.ts';
import { NUTRIENTS } from '../diet/nutrients.ts';
import { DIET_TYPES, ENTRY_ORIGINS, FOOD_SOURCES, HOUSEHOLD_MEASURES } from '../diet/vocab.ts';
import { CATEGORIES, EQUIPMENT, MOVEMENT_PATTERNS } from '../exercises.ts';
import { DATA_KINDS, REMINDER_KINDS } from '../lifestyle.ts';
import { METRICS } from '../metrics.ts';
import { LEGACY_GYM_SLUGS, MUSCLE_GROUP_IDS, MUSCLE_SLUGS, muscleGroup, muscleLeaf } from '../muscles/taxonomy.ts';
import { PERF_METRICS } from '../performance.ts';
import { SET_TYPES } from '../set-types.ts';
import { SLEEP_STAGES, SLEEP_TAGS, SLEEP_VITALS } from '../sleep/vocab.ts';
import {
  ACCOUNT_VISIBILITIES,
  AUDIENCES,
  DEFAULT_PRIVACY,
  PRIVACY_KINDS,
  PRIVACY_KIND_AUDIENCES,
  SOCIAL_NOTIFICATION_KINDS,
  SOCIAL_NOTIFICATION_LABELS,
  VIEWER_TIERS,
  audienceAllows,
} from '../social.ts';
import { FIXED_QUANTITIES, QUANTITIES } from '../units.ts';

export type LookupValue = string | number | boolean | null;
export interface Lookup {
  table: string;
  cols: string[];
  key: string[];
  rows: LookupValue[][];
  /** The table has retired_at: values left out of TS get it. */
  retire?: boolean;
}


/** Every combination of the privacy rule, in a fixed order (3 × 4 × 2 × 2 = 48). */
export function audienceRules() {
  return AUDIENCES.flatMap((audience) =>
    VIEWER_TIERS.flatMap((viewerTier) =>
      ACCOUNT_VISIBILITIES.flatMap((accountVisibility) =>
        [false, true].map((ownerMinor) => ({ audience, viewerTier, accountVisibility, ownerMinor, allowed: audienceAllows(audience, viewerTier, accountVisibility, ownerMinor) })),
      ),
    ),
  );
}

function muscleRows(): LookupValue[][] {
  const rows = new Map<string, LookupValue[]>();
  for (const id of MUSCLE_GROUP_IDS) rows.set(id, [id, muscleGroup(id).parentId, 'group']);
  for (const id of MUSCLE_SLUGS) rows.set(id, [id, muscleLeaf(id).groupId, 'leaf']);
  for (const id of LEGACY_GYM_SLUGS) if (!rows.has(id)) rows.set(id, [id, null, 'legacy']);
  // Parents first, so the self-reference holds row by row.
  const depth = (id: string | null): number => (id == null ? 0 : 1 + depth(rows.get(id)![1] as string | null));
  return [...rows.values()].sort((a, b) => depth(a[0] as string) - depth(b[0] as string) || (a[0] as string).localeCompare(b[0] as string));
}

/** Every lookup table's rows from the TS vocabularies (nutrient_references comes from its CSV, in the generator). */
export function lookups(): Lookup[] {
  const quantityRows: LookupValue[][] = [...QUANTITIES.map((q) => [q.id, q.si]), ...FIXED_QUANTITIES.map((q) => [q.id, q.si])];
  const unitRows: LookupValue[][] = [...QUANTITIES, ...FIXED_QUANTITIES].flatMap((q) => (q.units as readonly string[]).map((u) => [q.id, u]));
  return [
    { table: 'quantities', cols: ['id', 'si'], key: ['id'], rows: quantityRows, retire: true },
    { table: 'units', cols: ['quantity_id', 'id'], key: ['quantity_id', 'id'], rows: unitRows, retire: true },
    {
      table: 'metrics',
      cols: ['id', 'quantity_id', 'bit', 'better', 'load_role'],
      key: ['id'],
      rows: METRICS.map((m, i) => [m.id, m.quantity, i, m.better, 'loadRole' in m ? m.loadRole : null]),
      retire: true,
    },
    { table: 'set_types', cols: ['id', 'counts', 'position'], key: ['id'], rows: SET_TYPES.map((s, i) => [s.id, s.counts, i]), retire: true },
    { table: 'equipment', cols: ['id'], key: ['id'], rows: EQUIPMENT.map((e) => [e.id]), retire: true },
    { table: 'exercise_categories', cols: ['id'], key: ['id'], rows: CATEGORIES.map((c) => [c.id]), retire: true },
    { table: 'movement_patterns', cols: ['id'], key: ['id'], rows: MOVEMENT_PATTERNS.map((p) => [p.id]), retire: true },
    { table: 'muscles', cols: ['id', 'parent_id', 'kind'], key: ['id'], rows: muscleRows(), retire: true },
    { table: 'perf_metrics', cols: ['id', 'scope'], key: ['id'], rows: PERF_METRICS.map((p) => [p.id, p.scope]), retire: true },
    {
      table: 'agent_scopes',
      cols: ['id', 'kind', 'requires'],
      key: ['id'],
      // Required scopes first, so the self-reference holds row by row.
      rows: [...AGENT_SCOPES]
        .sort((a, b) => Number(SCOPE_REQUIRES[a] != null) - Number(SCOPE_REQUIRES[b] != null))
        .map((s) => [s, (READ_SCOPES as readonly string[]).includes(s) ? 'read' : 'write', SCOPE_REQUIRES[s] ?? null]),
      retire: true,
    },
    { table: 'audiences', cols: ['id'], key: ['id'], rows: AUDIENCES.map((a) => [a]) },
    { table: 'privacy_kinds', cols: ['id', 'default_audience'], key: ['id'], rows: PRIVACY_KINDS.map((k) => [k, DEFAULT_PRIVACY.audiences[k]]) },
    {
      table: 'privacy_kind_audiences',
      cols: ['privacy_kind', 'audience'],
      key: ['privacy_kind', 'audience'],
      rows: PRIVACY_KINDS.flatMap((k) => PRIVACY_KIND_AUDIENCES[k].map((a) => [k, a])),
    },
    {
      table: 'audience_rules',
      cols: ['audience', 'viewer_tier', 'account_visibility', 'owner_minor', 'allowed'],
      key: ['audience', 'viewer_tier', 'account_visibility', 'owner_minor'],
      rows: audienceRules().map((r) => [r.audience, r.viewerTier, r.accountVisibility, r.ownerMinor, r.allowed]),
    },
    {
      table: 'notification_kinds',
      cols: ['id', 'default_push', 'label'],
      key: ['id'],
      rows: SOCIAL_NOTIFICATION_KINDS.map((k) => [k, DEFAULT_PRIVACY.notify[k], SOCIAL_NOTIFICATION_LABELS[k]]),
    },
    { table: 'nutrients', cols: ['id', 'unit', 'position'], key: ['id'], rows: NUTRIENTS.map((n, i) => [n.id, n.unit, i]) },
    { table: 'household_measures', cols: ['id', 'default_basis_unit'], key: ['id'], rows: HOUSEHOLD_MEASURES.map((m) => [m.id, m.basis]) },
    { table: 'food_sources', cols: ['id', 'kind', 'licence', 'attribution'], key: ['id'], rows: FOOD_SOURCES.map((s) => [s.id, s.kind, s.licence, s.attribution]) },
    { table: 'entry_origins', cols: ['id'], key: ['id'], rows: ENTRY_ORIGINS.map((x) => [x]) },
    { table: 'diet_types', cols: ['id'], key: ['id'], rows: DIET_TYPES.map((x) => [x]) },
    { table: 'body_fat_methods', cols: ['id'], key: ['id'], rows: BODY_FAT_METHODS.map((x) => [x]) },
    { table: 'composition_kinds', cols: ['id', 'quantity_id'], key: ['id'], rows: COMPOSITION_KINDS.map((x) => [x.id, x.quantity]) },
    {
      table: 'measurement_sites',
      cols: ['id', 'sided', 'posed', 'position'],
      key: ['id'],
      rows: MEASUREMENT_SITES.map((s, i) => [s.id, s.sided, s.posed, i]),
    },
    { table: 'photo_poses', cols: ['id'], key: ['id'], rows: PHOTO_POSES.map((x) => [x]) },
    { table: 'sleep_stages', cols: ['id', 'asleep'], key: ['id'], rows: SLEEP_STAGES.map((x) => [x.id, x.asleep]) },
    { table: 'sleep_vitals', cols: ['id', 'unit'], key: ['id'], rows: SLEEP_VITALS.map((x) => [x.id, x.unit]) },
    { table: 'sleep_tags', cols: ['id', 'automatic'], key: ['id'], rows: SLEEP_TAGS.map((x) => [x.id, x.automatic]) },
    { table: 'data_kinds', cols: ['id'], key: ['id'], rows: DATA_KINDS.map((x) => [x]) },
    { table: 'reminder_kinds', cols: ['id'], key: ['id'], rows: REMINDER_KINDS.map((x) => [x]) },
    { table: 'cycle_flows', cols: ['id'], key: ['id'], rows: CYCLE_FLOWS.map((x) => [x]) },
  ];
}

