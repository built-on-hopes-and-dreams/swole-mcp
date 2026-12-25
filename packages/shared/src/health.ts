/**
 * Records from a phone's health store (Android Health Connect, Apple Health) as Swole imports them
 * (lifestyle 2.8 "Health Connect importer", ADR 0054). An adapter turns each platform record into one
 * of these; the importer checks it with `importProblem` (the same rules the import command applies,
 * which are the manual entry's: one rule for every source, 2.14 "Import validation") and runs
 * `import_health_records` with the ones that pass. A record that fails is listed under "Not imported"
 * with the reason, so one bad record never blocks the rest.
 */
import { z } from 'zod';
import { COMPOSITION_KINDS, CYCLE_FLOWS } from './body.ts';
import { IMPORT } from './lifestyle-constants.ts';
import { ROW } from './db/rows.gen.ts';
import { bodyMassSchema } from './profile.ts';
import { ISSUED_AT_SKEW_MS } from './sync.ts';
import { SLEEP_STAGES, SLEEP_VITALS } from './sleep/vocab.ts';

/** Where imported data comes from: `app.data_sources.kind`. */
export const HEALTH_PLATFORMS = ['health_connect', 'healthkit'] as const;
export type HealthPlatformId = (typeof HEALTH_PLATFORMS)[number];

/** What the importer reads, each with its own permission and change token. */
export const IMPORT_KINDS = ['weight', 'body_fat', 'composition', 'sleep', 'steps', 'cycle'] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

/** What Swole can write back (off by default, per kind): food entries, water, manual weigh-ins and manual sleep. */
export const WRITE_KINDS = ['food', 'water', 'weight', 'sleep'] as const;
export type WriteKind = (typeof WRITE_KINDS)[number];

/** The data kind (`source_preferences.data_kind`) each import kind's preferred source is picked under. */
export const DATA_KIND_OF: Record<ImportKind, string> = {
  weight: 'weight',
  body_fat: 'body_fat',
  composition: 'body_composition',
  sleep: 'sleep',
  steps: 'steps',
  cycle: 'cycle',
};

/** A session at most this long: two sleep periods merged by mistake are refused (as log_sleep). */
export const SLEEP_SESSION_MAX_MS = 24 * 3_600_000;

/**
 * Plausible ranges per overnight vital (owner's answers O6): heart rate 20–250 bpm, HRV 1–500 ms,
 * breathing 4–60 a minute, SpO2 50–100 %. The database checks the same (sleep_session_vitals__value__range).
 * Skin temperature change: ±10 K, beyond any reading a skin sensor reports as a change from its baseline.
 */
export const VITAL_RANGE: Record<(typeof SLEEP_VITALS)[number]['id'], readonly [number, number]> = {
  min_hr_5m: [20, 250],
  hrv_rmssd: [1, 500],
  respiratory_rate: [4, 60],
  spo2_avg: [0.5, 1],
  spo2_min: [0.5, 1],
  skin_temp_delta: [-10, 10],
};

const isoTime = z.iso.datetime({ offset: true });
const externalId = z.string().min(1).max(200);
const origin = z.string().min(1).max(200).describe('The writing app: a Health Connect package name or an Apple Health bundle id.');
const stageIds = SLEEP_STAGES.map((s) => s.id) as [string, ...string[]];
const vitalIds = SLEEP_VITALS.map((v) => v.id) as [(typeof SLEEP_VITALS)[number]['id'], ...(typeof SLEEP_VITALS)[number]['id'][]];
const compositionIds = COMPOSITION_KINDS.map((c) => c.id) as [(typeof COMPOSITION_KINDS)[number]['id'], ...(typeof COMPOSITION_KINDS)[number]['id'][]];

export const importRecordSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('weight'), externalId, origin, at: isoTime, massKg: bodyMassSchema, method: z.enum(['scale', 'manual']) }),
  z.strictObject({ kind: z.literal('body_fat'), externalId, origin, at: isoTime, fraction: ROW.body_fat_readings.shape.fraction, method: z.enum(['scale', 'estimate']) }),
  z.strictObject({ kind: z.literal('composition'), externalId, origin, at: isoTime, composition: z.enum(compositionIds), value: ROW.body_composition_readings.shape.value }),
  z.strictObject({
    kind: z.literal('sleep'),
    externalId,
    origin,
    startAt: isoTime,
    endAt: isoTime,
    segments: z.array(z.strictObject({ start: isoTime, end: isoTime, stage: z.enum(stageIds) })).max(2000),
    vitals: z.array(z.strictObject({ vitalId: z.enum(vitalIds), value: z.number() })).max(SLEEP_VITALS.length),
  }),
  z.strictObject({ kind: z.literal('steps'), origin, day: z.iso.date(), steps: ROW.step_counts.shape.steps }),
  z.strictObject({ kind: z.literal('cycle'), externalId, origin, day: z.iso.date(), flow: z.enum(CYCLE_FLOWS) }),
]);
export type ImportRecord = z.infer<typeof importRecordSchema>;

/**
 * A record removed at its source: deleted here too (it was imported under this platform). Steps are a
 * day's count per app with no record id: when a day counted again in full no longer has an app whose
 * count this phone imported, the deletion names that app and the count this phone wrote (`gone`), and
 * the row goes only while it still holds that count. A count another phone wrote (an app this phone
 * never imported that day, or a newer count) is never removed by this phone's recount.
 */
export const importDeletionSchema = z.union([
  z.strictObject({ kind: z.enum(IMPORT_KINDS.filter((k) => k !== 'steps') as [ImportKind, ...ImportKind[]]), externalId }),
  z.strictObject({ kind: z.literal('steps'), day: z.iso.date(), gone: z.array(z.strictObject({ origin, steps: ROW.step_counts.shape.steps })).min(1).max(IMPORT.batchRecords) }),
]);
export type ImportDeletion = z.infer<typeof importDeletionSchema>;

/** The record's time, for the "not in the future" rule every dated write follows. */
const latestTime = (r: ImportRecord): string | null => (r.kind === 'sleep' ? r.endAt : r.kind === 'steps' || r.kind === 'cycle' ? null : r.at);

/**
 * Why a record can't be imported, in the user's words, or null when it can: the input rules of the
 * matching manual command (ranges from the database's own checks), its time not in the future, and for
 * a night the rules log_sleep applies (it ends after it starts, at most 24 hours, stages inside it and
 * not overlapping, vitals in range).
 */
export function importProblem(raw: unknown, now: string): string | null {
  const parsed = importRecordSchema.safeParse(raw);
  if (!parsed.success) {
    const i = parsed.error.issues[0]!;
    return `${i.path.map(String).join('.') || 'record'}: ${i.message}`;
  }
  const r = parsed.data;
  const t = latestTime(r);
  if (t && Date.parse(t) > Date.parse(now) + ISSUED_AT_SKEW_MS) return 'It is in the future';
  if (r.kind !== 'sleep') return null;
  const start = Date.parse(r.startAt);
  const end = Date.parse(r.endAt);
  if (end <= start) return 'The sleep ends before it starts';
  if (end - start > SLEEP_SESSION_MAX_MS) return 'A sleep lasts at most 24 hours';
  const segs = [...r.segments].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  for (const [i, g] of segs.entries()) {
    if (Date.parse(g.end) <= Date.parse(g.start)) return 'A stage ends before it starts';
    if (Date.parse(g.start) < start || Date.parse(g.end) > end) return 'A stage lies outside the sleep';
    if (i > 0 && Date.parse(g.start) < Date.parse(segs[i - 1]!.end)) return 'Stages overlap';
  }
  for (const v of r.vitals) {
    const [lo, hi] = VITAL_RANGE[v.vitalId];
    if (!(v.value >= lo && v.value <= hi)) return `${v.vitalId} ${v.value} is outside ${lo}–${hi}`;
  }
  return null;
}

/** The id an imported row takes: the same on every phone and on the server, so a second import is the same row. */
export const importRowParts = (sourceId: string, kind: ImportKind, external: string) => ['import', sourceId, kind, external] as const;
