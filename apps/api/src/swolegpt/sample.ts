/**
 * Made-up accounts for the import's tests, drawn from the input's own schemas: a field added to a schema is tried without
 * anyone writing a case for it. Every value comes from the edges on both sides of each limit in either app.
 */
import type { z } from 'zod';

/** A repeatable stream of random numbers (mulberry32). */
export function randomFrom(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  return { next, pick, chance: (p: number) => next() < p, upTo: (n: number) => Math.floor(next() * (n + 1)) };
}
export type Random = ReturnType<typeof randomFrom>;

export const NOW = Date.parse('2026-12-30T17:00:00.000Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const NUMBERS = [
  -1e300, -20, -1, -0.5, 0, 5e-324, 0.01, 0.1, 0.5, 1, 2, 2.5, 5, 8, 8.5, 10, 10.5, 19.999, 20, 20.5, 21, 50, 50.5, 60, 72.4, 100, 100.5, 180, 400, 400.5, 500, 501, 999, 1000, 1000.5, 1001, 2000, 2000.5, 3600, 3601, 5000, 86_400, 86_401, 100_000,
  100_001, 1_000_000, 1_000_001, 1.7e9, NOW, NOW + 1, 8.64e15, 8.65e15, Number.MAX_SAFE_INTEGER, 1e300,
];
const long = (n: number) => 'Slow eccentric with a pause at the bottom, '.repeat(Math.ceil(n / 43)).slice(0, n);
const TEXTS = ['', ' ', 'Push', 'Bench Press', ' bench  press ', 'pullups', 'Pull Ups', 'My own lift', 'Incline  Walk', 'Felt easy', 'a\u0000b', '\u0000', '\ud83d', '💪'.repeat(45), `${'x'.repeat(79)}💪`, long(40), long(41), long(80), long(81), long(120), long(121), long(500), long(501), long(2001), long(4001), 'a/b', '"], ["', '−5 °C 日本'];
const IDS = ['a', 'b', 'c', 'a/b', '["a"]', 'cat-bench', 'cat-pullups', 'cat-treadmill', 'known:1', 'known:2', '5f9b1c52-6f0e-4a53-9d1f-0d8f3a4c7e21'];
const KEYS = ['weight', 'reps', 'duration', 'distance', 'incline', 'effort', 'weight 2', '', 'constructor'];

type Make = (r: Random, near: number) => unknown;
const time: Make = (r, near) => (r.chance(0.7) ? near + r.pick([0, 0.5, 1, 60_000, 20 * 60_000, HOUR, 3 * HOUR, DAY - 1, DAY, DAY + 1, -1, -HOUR]) : r.pick(NUMBERS));
const day: Make = (r) => r.pick(['0001-01-01', '1969-12-31', '1970-01-01', '2024-02-29', '2026-09-01', '2026-12-01', '2026-12-30', '2026-12-31', '2027-03-01', '2036-12-31', '2037-01-01', '9999-12-31']);
const id: Make = (r) => r.pick(IDS);
const MUSCLE = ['chest', 'upper-back', 'deltoids', 'quadriceps', 'gluteal', 'upper-chest', 'front-delt', 'back', 'biceps-long-head', 'latissimus-dorsi'];
/** Fields whose rule a schema can't tell a generator: how to draw one that is worth trying. */
const FIELDS: Record<string, Make> = {
  startedAt: time,
  endedAt: time,
  completedAt: time,
  recordedAt: time,
  updatedAt: time,
  loggedAt: time,
  startDate: day,
  endDate: day,
  planFrom: day,
  date: day,
  since: day,
  day,
  id,
  catalogExerciseId: (r) => (r.chance(0.6) ? r.pick(IDS) : undefined),
  aliases: (r) => (r.chance(0.2) ? Array.from({ length: 24 }, (_, i) => `Lift ${i}`) : undefined),
  templateId: id,
  routineId: id,
  metricKey: (r) => r.pick(KEYS),
  timeZone: (r) => r.pick(['Asia/Kolkata', 'America/New_York', 'UTC', 'Pacific/Kiritimati', '+05:30', 'Mars/Base']),
  time: (r) => r.pick(['00:00', '07:30', '23:59']),
  slug: (r) => r.pick(MUSCLE),
  metrics: (r) =>
    r.chance(0.7)
      ? r.pick([
          [{ key: 'weight', kind: 'weight' }, { key: 'reps', kind: 'count' }],
          [{ key: 'reps', kind: 'count' }],
          [{ key: 'weight', kind: 'weight', optional: true }, { key: 'duration', kind: 'duration' }],
          [{ key: 'duration', kind: 'duration' }, { key: 'distance', kind: 'distance' }, { key: 'incline', kind: 'degree' }],
        ])
      : undefined,
  key: (r) => r.pick(KEYS),
  units: (r) => (r.chance(0.6) ? r.pick([{}, { weight: 'lb' }, { distance: 'ft' }, { weight: 'stone' }, { count: 'reps' }, { distance: 'mi', weight: 'kg' }]) : undefined),
  equipment: (r) => [r.pick(['barbell', 'other', 'bodyweight', 'Smith machine', '']), 'barbell'].slice(0, r.upTo(2)),
  categories: (r) => [r.pick(['strength', 'cardio', 'legs day', ''])].slice(0, r.upTo(1)),
};

interface Def {
  type: string;
  shape?: Record<string, z.ZodType>;
  element?: z.ZodType;
  options?: z.ZodType[];
  entries?: Record<string, string>;
  values?: unknown[];
  innerType?: z.ZodType;
  keyType?: z.ZodType;
  valueType?: z.ZodType;
  in?: z.ZodType;
}
const defOf = (s: z.ZodType) => (s as unknown as { _zod: { def: Def } })._zod.def;

/** Shares of muscles that add up to 1, as SwoleGPT checked them. */
function shares(r: Random) {
  const n = r.upTo(3);
  const slugs = [...new Set(Array.from({ length: n }, () => r.pick(MUSCLE)))];
  return slugs.map((slug) => ({ slug, share: 1 / slugs.length }));
}

/** One value the schema takes. `near`: the moment times cluster around. */
export function sample(schema: z.ZodType, r: Random, near = NOW - 40 * DAY, field = ''): unknown {
  for (let tries = 0; tries < 400; tries++) {
    const v = field === 'muscles' ? shares(r) : (FIELDS[field]?.(r, near) ?? draw(schema, r, near));
    if (schema.safeParse(v).success) return v;
  }
  throw new Error(`no sample for ${field || defOf(schema).type}`);
}

function draw(schema: z.ZodType, r: Random, near: number): unknown {
  const def = defOf(schema);
  switch (def.type) {
    case 'object': {
      const at = def.shape!.startedAt ? near + r.upTo(30) * DAY : near;
      return Object.fromEntries(Object.entries(def.shape!).flatMap(([k, s]) => {
        const v = sample(s, r, at, k);
        return v === undefined ? [] : [[k, v]];
      }));
    }
    case 'array':
      return Array.from({ length: r.chance(0.02) ? r.pick([32, 52]) : r.upTo(3) }, () => sample(def.element!, r, near));
    case 'record':
      return Object.fromEntries(Array.from({ length: r.upTo(4) }, () => [defOf(def.keyType!).type === 'enum' ? sample(def.keyType!, r, near) : r.pick(KEYS), sample(def.valueType!, r, near)]));
    case 'union':
      return sample(r.pick(def.options!), r, near);
    case 'optional':
      return r.chance(0.3) ? undefined : sample(def.innerType!, r, near);
    case 'nullable':
      return r.chance(0.2) ? null : sample(def.innerType!, r, near);
    case 'enum':
      return r.pick(Object.values(def.entries!));
    case 'literal':
      return r.pick(def.values!);
    case 'boolean':
      return r.chance(0.7);
    case 'number':
      return r.chance(0.5) ? r.pick([5, 8, 10, 20, 60, 100]) : r.pick(NUMBERS);
    case 'string':
      return r.pick(TEXTS);
    case 'unknown':
      return r.pick([null, 1, 'x']);
    case 'pipe':
      return draw(def.in!, r, near);
    default:
      throw new Error(`no way to draw a ${def.type}`);
  }
}

/** The same records with no id twice, as SwoleGPT's database kept them. */
export function oneOfEachId<T extends { id: string }>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.map((x, i) => {
    const id = seen.has(x.id) ? `${x.id}#${i}` : x.id;
    seen.add(id);
    return { ...x, id };
  });
}
