/**
 * Set types. Which ones an exercise offers is data, not code: the catalog lists the structural
 * types per exercise (warm-up, main, left/right for one-side moves, cool-down), and technique
 * types (drop, failure) are added when the exercise's metrics make them meaningful.
 */
import { z } from 'zod';
import type { MetricId } from './metrics.ts';

export const SET_TYPES = [
  { id: 'warmup', label: 'Warm-up', short: 'W', counts: false, detail: 'Not in your totals' },
  { id: 'main', label: 'Working', short: null, counts: true, detail: 'A normal set' },
  { id: 'left', label: 'Left side', short: 'L', counts: true, detail: 'One side at a time' },
  { id: 'right', label: 'Right side', short: 'R', counts: true, detail: 'One side at a time' },
  { id: 'drop', label: 'Drop set', short: 'D', counts: true, detail: 'Less weight, no rest', needs: ['reps', 'load|added_load'] },
  { id: 'failure', label: 'To failure', short: 'F', counts: true, detail: 'Until no more reps', needs: ['reps'] },
  { id: 'cooldown', label: 'Cool-down', short: 'C', counts: false, detail: 'Not in your totals' },
] as const satisfies readonly {
  id: string;
  label: string;
  /** Letter in the set column; null = numbered. */
  short: string | null;
  /** Counts toward sets, volume, reps and muscle load. */
  counts: boolean;
  detail: string;
  /** Technique types: offered only when every entry matches a metric ("a|b" = either). */
  needs?: readonly string[];
}[];

export type SetTypeId = (typeof SET_TYPES)[number]['id'];
export const SET_TYPE_IDS = SET_TYPES.map((s) => s.id) as [SetTypeId, ...SetTypeId[]];
export const setTypeIdSchema = z.enum(SET_TYPE_IDS);

export const setType = (id: SetTypeId) => SET_TYPES.find((s) => s.id === id)!;

/** Types an exercise offers: its catalog types plus technique types its metrics support, in registry order. */
export function setTypesFor(catalogTypes: readonly SetTypeId[], metrics: readonly MetricId[]): SetTypeId[] {
  const has = (need: string) => need.split('|').some((m) => metrics.includes(m as MetricId));
  return SET_TYPES.filter((s) => catalogTypes.includes(s.id) || ('needs' in s && s.needs.every(has))).map((s) => s.id);
}

/**
 * Labels for the set column: counting sets are numbered, the rest show their letter.
 * A left/right pair shares one number ("2L", "2R").
 */
export function setLabels(sets: readonly { type: SetTypeId }[]): string[] {
  let n = 0;
  let open: 'left' | 'right' | null = null; // side waiting for its pair
  return sets.map(({ type }) => {
    const def = setType(type);
    if (type === 'left' || type === 'right') {
      if (open && open !== type) {
        open = null;
        return `${n}${def.short}`;
      }
      open = type;
      return `${++n}${def.short}`;
    }
    open = null;
    if (type === 'main') return String(++n);
    return def.short!;
  });
}

/**
 * A set named in a sentence or a title, from its type and its label in the set column: "Set 2",
 * "Set 2, left side", "Warm-up set". The letter alone ("Set W") is only for the column.
 */
export function setName(type: SetTypeId, label: string): string {
  if (type === 'left' || type === 'right') return `Set ${parseInt(label, 10)}, ${setType(type).label.toLowerCase()}`;
  if (type === 'main') return `Set ${label}`;
  if (type === 'failure') return 'Set to failure';
  return type === 'drop' ? setType(type).label : `${setType(type).label} set`;
}

/** A name that starts with a capital, as the middle of a sentence has it: "Delete warm-up set?". */
export const inSentence = (name: string): string => name.charAt(0).toLowerCase() + name.slice(1);
