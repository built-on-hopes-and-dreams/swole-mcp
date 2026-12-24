/**
 * Set types. Which ones an exercise offers is data, not code: the catalog lists the structural
 * types per exercise (warm-up, main, left/right for one-side moves, cool-down), and technique
 * types (drop, failure) are added when the exercise's metrics make them meaningful.
 */
import { z } from 'zod';
import type { MetricId } from './metrics.ts';

export const SET_TYPES = [
  { id: 'warmup', label: 'Warm-up', short: 'W', counts: false, choice: true, detail: 'Getting ready for the work' },
  { id: 'main', label: 'Working', short: null, counts: true, choice: false, detail: 'A normal set' },
  { id: 'left', label: 'Left side', short: 'L', counts: true, choice: false, detail: 'Trains your left side only' },
  { id: 'right', label: 'Right side', short: 'R', counts: true, choice: false, detail: 'Trains your right side only' },
  { id: 'drop', label: 'Drop set', short: 'D', counts: true, choice: true, detail: 'Less weight, no rest', needs: ['reps', 'load|added_load'] },
  { id: 'failure', label: 'To failure', short: 'F', counts: true, choice: true, detail: 'Until no more reps', needs: ['reps'] },
  { id: 'cooldown', label: 'Cool-down', short: 'C', counts: false, choice: true, detail: 'Easing off at the end' },
] as const satisfies readonly {
  id: string;
  label: string;
  /** Letter in the set column; null = numbered. */
  short: string | null;
  /** Counts toward sets, volume, reps, records and muscle work unless the user chose otherwise (ADR 0068). */
  counts: boolean;
  /** The user may choose whether it counts. Working and one-side sets always do. */
  choice: boolean;
  detail: string;
  /** Technique types: offered only when every entry matches a metric ("a|b" = either). */
  needs?: readonly string[];
}[];

export type SetTypeId = (typeof SET_TYPES)[number]['id'];
export const SET_TYPE_IDS = SET_TYPES.map((s) => s.id) as [SetTypeId, ...SetTypeId[]];
export const setTypeIdSchema = z.enum(SET_TYPE_IDS);

export const setType = (id: SetTypeId) => SET_TYPES.find((s) => s.id === id)!;

/** The set types that count for one person: every total, record and chart goes by it (ADR 0068). */
export type CountedSets = ReadonlySet<SetTypeId>;
/** What a person chose: only the types they set other than the default need be here. */
export type SetCountChoices = Partial<Record<SetTypeId, boolean>>;
/** The types a person may choose about. */
export const CHOOSABLE_SET_TYPES = SET_TYPES.filter((s) => s.choice).map((s) => s.id);

export function countedSetTypes(choices: SetCountChoices = {}): CountedSets {
  return new Set(SET_TYPES.filter((s) => (s.choice ? (choices[s.id] ?? s.counts) : s.counts)).map((s) => s.id));
}
export const COUNTED_BY_DEFAULT: CountedSets = countedSetTypes();
/** One text per rule, for cache keys. */
export const countedKey = (c: CountedSets) => SET_TYPE_IDS.filter((id) => c.has(id)).join(',');

/**
 * How many sets a list of sets is: a left and a right set are one set, done one side at a time, so
 * each side is counted and the side with more decides.
 */
export function setCount(sets: readonly { type: SetTypeId }[]): number {
  let both = 0;
  let left = 0;
  let right = 0;
  for (const { type } of sets) {
    if (type === 'left') left++;
    else if (type === 'right') right++;
    else both++;
  }
  return both + Math.max(left, right);
}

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
