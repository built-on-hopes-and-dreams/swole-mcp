/**
 * Apple Health behind the importer's HealthStore (lifestyle 2.8, O-7: the iOS importer is kept), with
 * @kingstinct/react-native-healthkit. Anchored queries per sample type stand in for Health Connect's
 * change tokens (an anchor never expires). Apple Health keeps samples, not sessions: a night is an
 * in-bed sample and the stages inside it (hkMap.nightsFromHk), and any change to sleep samples rebuilds
 * the nights around it. HRV is read as RMSSD, the one figure Swole stores (Apple's older SDNN is a
 * different measure and is not imported). Apple Health keeps no bone mass, water mass or BMR
 * reading, and its sleeping wrist temperature is absolute, not a change from baseline: those are not
 * imported from it. Writes carry HealthKit's sync identifier and version, so a newer version of a row
 * replaces the sample it wrote.
 *
 * Apple Health never says what the user let Swole read (a denied type just reads empty), so what Swole
 * asked for is what it reads; the answer is kept on the phone.
 */
import { Linking } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
  ComparisonPredicateOperator,
  UpdateFrequency,
  deleteObjects,
  enableBackgroundDelivery,
  isHealthDataAvailableAsync,
  isObjectTypeAvailable,
  queryCategorySamples,
  queryCategorySamplesWithAnchor,
  queryQuantitySamples,
  queryQuantitySamplesWithAnchor,
  queryStatisticsCollectionForQuantitySeparateBySource,
  requestAuthorization,
  saveCategorySample,
  saveQuantitySample,
} from '@kingstinct/react-native-healthkit';
import { DAY_MS, IMPORT, KCAL, SLEEP_SESSION_MAX_MS, deviceDay, type ImportKind, type ImportRecord, type WriteKind } from '@swole/shared';
import { vitalsFrom } from './hcMap';
import {
  HK_DIETARY,
  HK_ENERGY,
  HK_STAGE_OUT,
  bodyFatFromHk,
  bucketAverages,
  cycleFromHk,
  leanMassFromHk,
  nightPeriod,
  nightsFromHk,
  sleepFromNight,
  syncId,
  weightFromHk,
  type HkSample,
  type Night,
} from './hkMap';
import type { Grants, HealthStore, ReadBatch, WriteRecord } from './store';

/* The library's identifier and unit types are exact string unions; the tables below hold them as text. */
/* eslint-disable @typescript-eslint/no-explicit-any */
const q = (id: string) => id as any;

const SLEEP_ANALYSIS = 'HKCategoryTypeIdentifierSleepAnalysis';
const MENSTRUAL_FLOW = 'HKCategoryTypeIdentifierMenstrualFlow';
const QUANTITY: Partial<Record<ImportKind, { id: string; unit: string }>> = {
  weight: { id: 'HKQuantityTypeIdentifierBodyMass', unit: 'kg' },
  body_fat: { id: 'HKQuantityTypeIdentifierBodyFatPercentage', unit: '%' },
  composition: { id: 'HKQuantityTypeIdentifierLeanBodyMass', unit: 'kg' },
};
const STEPS = 'HKQuantityTypeIdentifierStepCount';
const HEART_RATE = 'HKQuantityTypeIdentifierHeartRate';
const HRV_RMSSD = 'HKQuantityTypeIdentifierHeartRateVariabilityRMSSD';
const RESPIRATORY = 'HKQuantityTypeIdentifierRespiratoryRate';
const SPO2 = 'HKQuantityTypeIdentifierOxygenSaturation';
const WEIGHT_OUT = 'HKQuantityTypeIdentifierBodyMass';
const WATER_OUT = 'HKQuantityTypeIdentifierDietaryWater';
const SYNC_ID = 'HKMetadataKeySyncIdentifier';
const SYNC_VERSION = 'HKMetadataKeySyncVersion';

const readIds = (kind: ImportKind): string[] =>
  kind === 'sleep' ? [SLEEP_ANALYSIS, HEART_RATE, RESPIRATORY, SPO2, ...(isObjectTypeAvailable(q(HRV_RMSSD)) ? [HRV_RMSSD] : [])] : kind === 'steps' ? [STEPS] : kind === 'cycle' ? [MENSTRUAL_FLOW] : [QUANTITY[kind]!.id];
const writeIds = (kind: WriteKind): string[] =>
  kind === 'food' ? [HK_ENERGY, ...Object.values(HK_DIETARY).map((d) => d.id)] : kind === 'water' ? [WATER_OUT] : kind === 'weight' ? [WEIGHT_OUT] : [SLEEP_ANALYSIS];

/** What Swole asked Apple Health for on this phone (Apple Health won't say what was allowed). */
const ASKED_KEY = 'swole.healthkit.asked';
const asked = (): Grants => {
  const raw = SecureStore.getItem(ASKED_KEY);
  return raw ? (JSON.parse(raw) as Grants) : { read: [], write: [], background: false, history: true };
};

type Sample = HkSample & { quantity: number; value: number };
const sample = (x: unknown) => x as Sample;
const originsOf = (records: readonly ImportRecord[], labels: Map<string, string>) => [...new Set(records.map((r) => r.origin))].map((p) => ({ packageName: p, label: labels.get(p) ?? p }));
const labelsOf = (xs: readonly HkSample[]) => new Map(xs.map((s) => [s.sourceRevision.source.bundleIdentifier, s.sourceRevision.source.name]));

async function quantities(id: string, unit: string, from: Date, to: Date): Promise<Sample[]> {
  return ((await queryQuantitySamples(q(id), { limit: 0, unit: q(unit), filter: { date: { startDate: from, endDate: to } } })) as unknown[]).map(sample);
}

/** A night's vitals from its own source, inside its sleep period. */
async function vitalsFor(n: Night) {
  const [from, to] = nightPeriod(n);
  const mine = async (id: string, unit: string) => (isObjectTypeAvailable(q(id)) ? (await quantities(id, unit, from, to)).filter((s) => s.sourceRevision.source.bundleIdentifier === n.origin) : []);
  const hr = await mine(HEART_RATE, 'count/min');
  return vitalsFrom({
    hrBuckets: bucketAverages(hr.map((s) => ({ at: s.startDate, bpm: s.quantity })), from, to),
    hrv: (await mine(HRV_RMSSD, 'ms')).map((s) => s.quantity),
    respiratory: (await mine(RESPIRATORY, 'count/min')).map((s) => s.quantity),
    spo2Percent: (await mine(SPO2, '%')).map((s) => s.quantity * 100),
    skinDeltaC: [],
  });
}

async function sleepRecords(from: Date, to: Date): Promise<{ records: ImportRecord[]; labels: Map<string, string>; replaced: string[] }> {
  const samples = ((await queryCategorySamples(q(SLEEP_ANALYSIS), { limit: 0, filter: { date: { startDate: from, endDate: to } } })) as unknown[]).map(sample);
  const records: ImportRecord[] = [];
  const nights = nightsFromHk(samples);
  for (const n of nights) records.push(sleepFromNight(n, await vitalsFor(n)));
  return { records, labels: labelsOf(samples), replaced: nights.flatMap((n) => n.replaces) };
}

async function dailySteps(from: Date, to: Date): Promise<{ records: ImportRecord[]; labels: Map<string, string> }> {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const rows = await queryStatisticsCollectionForQuantitySeparateBySource(q(STEPS), ['cumulativeSum'], start, { day: 1 }, { filter: { date: { startDate: start, endDate: to } }, unit: q('count') });
  const labels = new Map(rows.map((r) => [r.source.bundleIdentifier, r.source.name]));
  return {
    records: rows.filter((r) => r.startDate && r.sumQuantity).map((r) => ({ kind: 'steps' as const, origin: r.source.bundleIdentifier, day: deviceDay(r.startDate!), steps: Math.round(r.sumQuantity!.quantity) })),
    labels,
  };
}

async function rangeOf(kind: ImportKind, from: Date, to: Date): Promise<ReadBatch> {
  if (kind === 'sleep') {
    const { records, labels, replaced } = await sleepRecords(from, to);
    return { records, deletions: [], origins: originsOf(records, labels), replaced };
  }
  if (kind === 'steps') {
    const { records, labels } = await dailySteps(from, to);
    return { records, deletions: [], origins: originsOf(records, labels), recounted: { from: deviceDay(from), to: deviceDay(to) } };
  }
  if (kind === 'cycle') {
    const xs = ((await queryCategorySamples(q(MENSTRUAL_FLOW), { limit: 0, filter: { date: { startDate: from, endDate: to } } })) as unknown[]).map(sample);
    const records = xs.map(cycleFromHk).filter((r): r is ImportRecord => !!r);
    return { records, deletions: [], origins: originsOf(records, labelsOf(xs)) };
  }
  const { id, unit } = QUANTITY[kind]!;
  const xs = await quantities(id, unit, from, to);
  const map = kind === 'weight' ? weightFromHk : kind === 'body_fat' ? bodyFatFromHk : leanMassFromHk;
  const records = xs.map(map);
  return { records, deletions: [], origins: originsOf(records, labelsOf(xs)) };
}

/** The anchored query of a kind's main type: what changed since `anchor` (undefined: from now on, nothing read). */
async function anchored(kind: ImportKind, anchor: string | undefined) {
  const filter = anchor ? undefined : { date: { startDate: new Date() } };
  const id = kind === 'sleep' ? SLEEP_ANALYSIS : kind === 'cycle' ? MENSTRUAL_FLOW : kind === 'steps' ? STEPS : QUANTITY[kind]!.id;
  const r = kind === 'sleep' || kind === 'cycle' ? await queryCategorySamplesWithAnchor(q(id), { limit: 0, anchor, filter }) : await queryQuantitySamplesWithAnchor(q(id), { limit: 0, anchor, filter, unit: kind === 'steps' ? q('count') : q(QUANTITY[kind]!.unit) });
  return { samples: (r.samples as unknown[]).map(sample), deleted: r.deletedSamples.map((d) => d.uuid), anchor: r.newAnchor };
}

async function removeRows(kind: WriteKind, ids: readonly string[]) {
  for (const id of ids)
    for (const type of writeIds(kind)) await deleteObjects(q(type), { metadata: { withMetadataKey: SYNC_ID, operatorType: ComparisonPredicateOperator.beginsWith, value: id } });
}

export function createHealthKit(ownOrigin: string): HealthStore {
  return {
    platform: 'healthkit',
    label: 'Apple Health',
    ownOrigin,

    async availability() {
      return (await isHealthDataAvailableAsync()) ? 'available' : 'unavailable';
    },
    // Background delivery wakes the app for new samples (the plugin adds the entitlement).
    backgroundSupported: async () => true,
    granted: async () => asked(),

    async request(want) {
      const toRead = [...new Set(want.read.flatMap(readIds))];
      const toShare = [...new Set(want.write.flatMap(writeIds))];
      await requestAuthorization({ toRead: toRead.map(q), toShare: toShare.map(q) });
      if (want.background) for (const id of toRead) await enableBackgroundDelivery(q(id), UpdateFrequency.hourly);
      const got: Grants = { read: [...want.read], write: [...want.write], background: want.background, history: true };
      SecureStore.setItem(ASKED_KEY, JSON.stringify(got));
      return got;
    },

    async startToken(kind) {
      return (await anchored(kind, undefined)).anchor;
    },

    async changes(kind, token) {
      const c = await anchored(kind, token);
      if (!c.samples.length && !c.deleted.length) return { records: [], deletions: [], origins: [], token: c.anchor, expired: false };
      if (kind === 'sleep' || kind === 'steps') {
        // Rebuild the nights (or the days' counts) around what changed; a deleted sample names no time, so then the window again.
        const now = new Date();
        const earliest = c.deleted.length || !c.samples.length ? now.getTime() - IMPORT.firstReadDays * DAY_MS : Math.min(...c.samples.map((s) => s.startDate.getTime())) - SLEEP_SESSION_MAX_MS;
        const batch = await rangeOf(kind, new Date(earliest), now);
        return { ...batch, deletions: kind === 'sleep' ? c.deleted : [], token: c.anchor, expired: false };
      }
      const records = kind === 'cycle' ? c.samples.map(cycleFromHk).filter((r): r is ImportRecord => !!r) : c.samples.map(kind === 'weight' ? weightFromHk : kind === 'body_fat' ? bodyFatFromHk : leanMassFromHk);
      return { records, deletions: c.deleted, origins: originsOf(records, labelsOf(c.samples)), token: c.anchor, expired: false };
    },

    readRange: rangeOf,

    async write(kind, records: readonly WriteRecord[]) {
      for (const r of records) {
        const meta = (part?: string) => ({ [SYNC_ID]: syncId(r.id, part), [SYNC_VERSION]: r.version }) as any;
        if (r.kind === 'food') {
          const at = new Date(r.at);
          if (r.values.energy_j != null) await saveQuantitySample(q(HK_ENERGY), q('kcal'), r.values.energy_j / KCAL, at, at, meta('energy'));
          for (const [k, d] of Object.entries(HK_DIETARY)) if (r.values[k] != null) await saveQuantitySample(q(d.id), q(d.unit), r.values[k]! * d.factor, at, at, meta(k));
        } else if (r.kind === 'water') await saveQuantitySample(q(WATER_OUT), q('mL'), r.volumeM3 * 1e6, new Date(r.at), new Date(r.at), meta());
        else if (r.kind === 'weight') await saveQuantitySample(q(WEIGHT_OUT), q('kg'), r.massKg, new Date(r.at), new Date(r.at), meta());
        else {
          // A night's stages may change in number: its old samples go before the new ones are saved.
          await removeRows('sleep', [r.id]);
          for (const [i, g] of r.segments.entries()) await saveCategorySample(q(SLEEP_ANALYSIS), (HK_STAGE_OUT[g.stage] ?? 1) as any, new Date(g.start), new Date(g.end), meta(String(i)));
        }
      }
    },

    remove: removeRows,

    // Apple Health's own app, where Sources lists Swole's access.
    openSettings: () => void Linking.openURL('x-apple-health://'),
  };
}
