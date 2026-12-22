/**
 * Android's Health Connect behind the importer's HealthStore (lifestyle 2.8, ADR 0054), with
 * react-native-health-connect 5.x. Change tokens per record type (a kind's token holds one per type it
 * reads), heart rate only as 5-minute averages over each sleep's period (no change token on heart rate:
 * continuous watches write tens of thousands of samples a day), steps as daily totals per writing app
 * (so the preferred source applies), other vitals from the source's samples inside the sleep period.
 * Writes upsert under our row id (clientRecordId) and delete by it.
 */
import Constants from 'expo-constants';
import {
  FeatureStatus,
  HealthConnectFeature,
  SdkAvailabilityStatus,
  aggregateGroupByDuration,
  aggregateGroupByPeriod,
  aggregateRecord,
  deleteRecordsByUuids,
  getChanges,
  getFeatureStatus,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  insertRecords,
  openHealthConnectSettings,
  readRecords,
  requestPermission,
  type HealthConnectRecord,
  type Permission,
  type RecordType,
} from 'react-native-health-connect';
import { DAY_MS, IMPORT, SLEEP, deviceDay, type ImportKind, type ImportRecord, type WriteKind } from '@swole/shared';
import {
  HC_WRITE_TYPE,
  bodyFatFromHc,
  compositionFromHc,
  cycleFromHc,
  hcTime,
  sleepFromHc,
  sleepPeriod,
  vitalsFrom,
  weightFromHc,
  toHc,
  type HcCompositionType,
  type HcInstant,
  type HcInterval,
  type SleepVitals,
} from './hcMap';
import type { Grants, HealthStore, ReadBatch, WriteRecord } from './store';

/** The record types behind each kind the importer reads. */
const READ_TYPES: Record<ImportKind, RecordType[]> = {
  weight: ['Weight'],
  body_fat: ['BodyFat'],
  composition: ['LeanBodyMass', 'BoneMass', 'BodyWaterMass', 'BasalMetabolicRate'],
  sleep: ['SleepSession'],
  steps: ['Steps'],
  cycle: ['MenstruationFlow'],
};
/** Read with each sleep for its vitals (asked for with sleep). */
const SLEEP_VITAL_TYPES: RecordType[] = ['HeartRate', 'HeartRateVariabilityRmssd', 'RespiratoryRate', 'OxygenSaturation'];
const SKIN: RecordType = 'SkinTemperature';

const BACKGROUND = 'BackgroundAccessPermission';
const HISTORY = 'ReadHealthDataHistory';

type AnyPermission = Parameters<typeof requestPermission>[0][number];
type Raw = Record<string, unknown> & { metadata?: { id?: string; dataOrigin?: string } };

let ready: Promise<boolean> | null = null;
const init = () => (ready ??= initialize());

async function readAll(type: RecordType, from: Date, to: Date, originFilter?: string[]): Promise<Raw[]> {
  const out: Raw[] = [];
  let pageToken: string | undefined;
  do {
    const page = await readRecords(type, { timeRangeFilter: { operator: 'between', startTime: from.toISOString(), endTime: to.toISOString() }, dataOriginFilter: originFilter, pageToken });
    out.push(...(page.records as unknown as Raw[]));
    pageToken = page.pageToken || undefined;
  } while (pageToken);
  return out;
}

/** Midnight of a local day on the phone (period aggregates are in the phone's own days). */
const localMidnight = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
};

export function createHealthConnect(): HealthStore {
  const backgroundSupported = async () => {
    await init();
    return (await getFeatureStatus(HealthConnectFeature.READ_HEALTH_DATA_IN_BACKGROUND)) === FeatureStatus.AVAILABLE;
  };
  const ownOrigin = String(Constants.expoConfig?.android?.package ?? '');
  let grantedTypes = new Set<string>();

  const refreshGrants = async (): Promise<Grants> => {
    await init();
    const perms = (await getGrantedPermissions()) as { accessType: string; recordType: string }[];
    grantedTypes = new Set(perms.filter((p) => p.accessType === 'read').map((p) => p.recordType));
    const writes = new Set(perms.filter((p) => p.accessType === 'write').map((p) => p.recordType));
    return {
      read: (Object.keys(READ_TYPES) as ImportKind[]).filter((k) => READ_TYPES[k].some((t) => grantedTypes.has(t))),
      write: (Object.keys(HC_WRITE_TYPE) as WriteKind[]).filter((k) => writes.has(HC_WRITE_TYPE[k])),
      background: grantedTypes.has(BACKGROUND),
      history: grantedTypes.has(HISTORY),
    };
  };

  /** A sleep's vitals from the source that wrote it, inside its sleep period; a type not allowed is skipped. */
  const vitalsFor = async (r: Raw & HcInterval & { stages?: { startTime: string; endTime: string; stage: number }[] }): Promise<SleepVitals> => {
    const [from, to] = sleepPeriod(r);
    const origin = r.metadata?.dataOrigin ? [r.metadata.dataOrigin] : undefined;
    const range = { operator: 'between' as const, startTime: from.toISOString(), endTime: to.toISOString() };
    const has = (t: string) => grantedTypes.has(t);
    const hrBuckets = has('HeartRate')
      ? (await aggregateGroupByDuration({ recordType: 'HeartRate', timeRangeFilter: range, timeRangeSlicer: { duration: 'SECONDS', length: SLEEP.hrBucketS }, dataOriginFilter: origin })).filter((b) => b.result.MEASUREMENTS_COUNT > 0).map((b) => b.result.BPM_AVG)
      : [];
    const values = async (t: RecordType, pick: (x: Raw) => number[]) => (has(t) ? (await readAll(t, from, to, origin)).flatMap(pick) : []);
    return vitalsFrom({
      hrBuckets,
      hrv: await values('HeartRateVariabilityRmssd', (x) => [Number(x.heartRateVariabilityMillis)]),
      respiratory: await values('RespiratoryRate', (x) => [Number(x.rate)]),
      spo2Percent: await values('OxygenSaturation', (x) => [Number(x.percentage)]),
      skinDeltaC: await values(SKIN, (x) => ((x.deltas as { time: string; delta: { inCelsius: number } }[] | undefined) ?? []).filter((d) => Date.parse(d.time) >= from.getTime() && Date.parse(d.time) <= to.getTime()).map((d) => d.delta.inCelsius)),
    });
  };

  const toRecords = async (type: RecordType, raws: Raw[]): Promise<ImportRecord[]> => {
    const out: ImportRecord[] = [];
    for (const r of raws) {
      if (type === 'Weight') out.push(weightFromHc(r as unknown as Parameters<typeof weightFromHc>[0]));
      else if (type === 'BodyFat') out.push(bodyFatFromHc(r as unknown as Parameters<typeof bodyFatFromHc>[0]));
      else if (type === 'MenstruationFlow') out.push(cycleFromHc(r as unknown as HcInstant & { flow?: number }));
      else if (type === 'SleepSession') out.push(sleepFromHc(r as unknown as Parameters<typeof sleepFromHc>[0], await vitalsFor(r as never)));
      else out.push(compositionFromHc(type as HcCompositionType, r as unknown as Parameters<typeof compositionFromHc>[1]));
    }
    return out;
  };

  /** Each app's daily steps for these local days (one truth per day: the preferred app's count is shown, never a sum). */
  const dailySteps = async (from: Date, to: Date): Promise<ImportRecord[]> => {
    const range = { operator: 'between' as const, startTime: from.toISOString(), endTime: to.toISOString() };
    const { dataOrigins } = await aggregateRecord({ recordType: 'Steps', timeRangeFilter: range });
    const out: ImportRecord[] = [];
    for (const origin of dataOrigins) {
      const days = await aggregateGroupByPeriod({ recordType: 'Steps', timeRangeFilter: range, timeRangeSlicer: { period: 'DAYS', length: 1 }, dataOriginFilter: [origin] });
      for (const d of days) out.push({ kind: 'steps', origin, day: d.startTime.slice(0, 10), steps: Math.round(d.result.COUNT_TOTAL) });
    }
    return out;
  };

  const originsOf = (records: readonly ImportRecord[]) => [...new Set(records.map((r) => r.origin))].map((p) => ({ packageName: p, label: p }));

  const types = (kind: ImportKind) => READ_TYPES[kind].filter((t) => grantedTypes.has(t));

  return {
    platform: 'health_connect',
    label: 'Health Connect',
    ownOrigin,

    async availability() {
      const s = await getSdkStatus();
      if (s === SdkAvailabilityStatus.SDK_AVAILABLE) return (await init()) ? 'available' : 'unavailable';
      return s === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED ? 'update_required' : 'unavailable';
    },

    backgroundSupported,

    granted: refreshGrants,

    async request(want) {
      await init();
      const skin = (await getFeatureStatus(HealthConnectFeature.SKIN_TEMPERATURE)) === FeatureStatus.AVAILABLE;
      const read = want.read.flatMap((k) => [...READ_TYPES[k], ...(k === 'sleep' ? [...SLEEP_VITAL_TYPES, ...(skin ? [SKIN] : [])] : [])]);
      const perms: AnyPermission[] = [
        ...read.map((recordType) => ({ accessType: 'read', recordType }) as Permission),
        ...want.write.map((k) => ({ accessType: 'write', recordType: HC_WRITE_TYPE[k] }) as Permission),
        ...(want.background && (await backgroundSupported()) ? [{ accessType: 'read', recordType: BACKGROUND } as AnyPermission] : []),
        ...(want.history && (await getFeatureStatus(HealthConnectFeature.READ_HEALTH_DATA_HISTORY)) === FeatureStatus.AVAILABLE ? [{ accessType: 'read', recordType: HISTORY } as AnyPermission] : []),
      ];
      await requestPermission(perms);
      return refreshGrants();
    },

    async startToken(kind) {
      await refreshGrants();
      const tokens: Record<string, string> = {};
      for (const t of types(kind)) tokens[t] = (await getChanges({ recordTypes: [t] })).nextChangesToken;
      return JSON.stringify(tokens);
    },

    async changes(kind, token) {
      await refreshGrants();
      const held = JSON.parse(token) as Record<string, string>;
      const next: Record<string, string> = {};
      const records: ImportRecord[] = [];
      const deletions: string[] = [];
      const touched = new Set<string>();
      for (const t of types(kind)) {
        // A type allowed after the token was made starts from now (its past comes with the next full read).
        let tk = held[t] ?? (await getChanges({ recordTypes: [t] })).nextChangesToken;
        for (;;) {
          const c = await getChanges({ changesToken: tk, recordTypes: [t] });
          if (c.changesTokenExpired) return { records: [], deletions: [], origins: [], token, expired: true };
          const raws = c.upsertionChanges.map((u) => u.record as unknown as Raw);
          if (kind === 'steps') for (const r of raws as unknown as HcInterval[]) touched.add(hcTime(r.startTime, r.startZoneOffset).slice(0, 10));
          else records.push(...(await toRecords(t, raws)));
          deletions.push(...c.deletionChanges.map((d) => d.recordId));
          tk = c.nextChangesToken;
          if (!c.hasMore) break;
        }
        next[t] = tk;
      }
      if (kind === 'steps' && (touched.size || deletions.length)) {
        // A deleted steps record names no day: the window's days are counted again.
        const now = new Date();
        const first = deletions.length ? deviceDay(new Date(now.getTime() - IMPORT.firstReadDays * DAY_MS)) : [...touched].sort()[0]!;
        records.push(...(await dailySteps(localMidnight(first), now)));
        return { records, deletions: [], origins: originsOf(records), recounted: { from: first, to: deviceDay(now) }, token: JSON.stringify(next), expired: false };
      }
      return { records, deletions: kind === 'steps' ? [] : deletions, origins: originsOf(records), token: JSON.stringify(next), expired: false };
    },

    async readRange(kind, from, to): Promise<ReadBatch> {
      await refreshGrants();
      if (kind === 'steps') {
        const records = await dailySteps(localMidnight(deviceDay(from)), to);
        return { records, deletions: [], origins: originsOf(records), recounted: { from: deviceDay(from), to: deviceDay(to) } };
      }
      const records: ImportRecord[] = [];
      for (const t of types(kind)) records.push(...(await toRecords(t, await readAll(t, from, to))));
      return { records, deletions: [], origins: originsOf(records) };
    },

    async write(kind, records: readonly WriteRecord[]) {
      await init();
      if (records.length) await insertRecords(records.map((r) => toHc(r, IMPORT.writeSpanMs)) as unknown as HealthConnectRecord[]);
    },

    async remove(kind, ids) {
      await init();
      if (ids.length) await deleteRecordsByUuids(HC_WRITE_TYPE[kind], [], [...ids]);
    },

    openSettings: () => openHealthConnectSettings(),
  };
}
