/**
 * Health Connect records to Swole's import records, and Swole's rows to Health Connect records
 * (lifestyle 2.8). Pure: no native module, so it is tested in Node. Numbers are the Health Connect
 * SDK's constants (androidx.health.connect.client: SleepSessionRecord.STAGE_TYPE_*,
 * MenstruationFlowRecord.FLOW_*, Metadata.RECORDING_METHOD_*), which react-native-health-connect
 * passes through unchanged.
 */
import { CYCLE_FLOWS, KCAL, canonicalInstant, isoAtOffset, offsetOf, type ImportRecord } from '@swole/shared';
import type { WriteRecord } from './store';
import { phoneOffsetAt } from './store';

/** What the library hands back for a record: its fields and metadata (records of every type share these). */
export interface HcMeta {
  id?: string;
  dataOrigin?: string;
  clientRecordId?: string;
  recordingMethod?: number;
}
interface Zone {
  totalSeconds: number;
}
export interface HcInstant {
  time: string;
  zoneOffset?: Zone | null;
  metadata?: HcMeta;
}
export interface HcInterval {
  startTime: string;
  endTime: string;
  startZoneOffset?: Zone | null;
  endZoneOffset?: Zone | null;
  metadata?: HcMeta;
}

/** Metadata.RECORDING_METHOD_MANUAL_ENTRY: typed in by the user in the writing app. */
const MANUAL_ENTRY = 3;

/** An instant at the offset the record names, else the phone's offset at that instant. */
export function hcTime(time: string, zone: Zone | null | undefined): string {
  const ms = Date.parse(time);
  return isoAtOffset(new Date(ms).toISOString(), zone ? Math.round(zone.totalSeconds / 60) : phoneOffsetAt(ms));
}

/** SleepSessionRecord.STAGE_TYPE_*: unknown and plain "sleeping" are unstaged sleep. */
export const HC_STAGE: Record<number, ImportRecordStage> = { 0: 'asleep', 1: 'awake', 2: 'asleep', 3: 'out_of_bed', 4: 'light', 5: 'deep', 6: 'rem', 7: 'awake' };
type ImportRecordStage = Extract<ImportRecord, { kind: 'sleep' }>['segments'][number]['stage'];

/** MenstruationFlowRecord.FLOW_*: unknown, light, medium, heavy. */
export const HC_FLOW: Record<number, (typeof CYCLE_FLOWS)[number]> = { 0: 'unspecified', 1: 'light', 2: 'medium', 3: 'heavy' };

const ext = (m: HcMeta | undefined) => String(m?.id ?? '');
const origin = (m: HcMeta | undefined) => String(m?.dataOrigin ?? '');

export function weightFromHc(r: HcInstant & { weight: { inKilograms: number } }): ImportRecord {
  return { kind: 'weight', externalId: ext(r.metadata), origin: origin(r.metadata), at: hcTime(r.time, r.zoneOffset), massKg: r.weight.inKilograms, method: r.metadata?.recordingMethod === MANUAL_ENTRY ? 'manual' : 'scale' };
}

/** Body fat typed into another app has no known method: Swole's word for that is an estimate. */
export function bodyFatFromHc(r: HcInstant & { percentage: number }): ImportRecord {
  return { kind: 'body_fat', externalId: ext(r.metadata), origin: origin(r.metadata), at: hcTime(r.time, r.zoneOffset), fraction: r.percentage / 100, method: r.metadata?.recordingMethod === MANUAL_ENTRY ? 'estimate' : 'scale' };
}

export type HcCompositionType = 'LeanBodyMass' | 'BoneMass' | 'BodyWaterMass' | 'BasalMetabolicRate';
export const COMPOSITION_OF: Record<HcCompositionType, 'lean_mass' | 'bone_mass' | 'body_water' | 'bmr'> = {
  LeanBodyMass: 'lean_mass',
  BoneMass: 'bone_mass',
  BodyWaterMass: 'body_water',
  BasalMetabolicRate: 'bmr',
};

export function compositionFromHc(type: HcCompositionType, r: HcInstant & { mass?: { inKilograms: number }; basalMetabolicRate?: { inWatts: number } }): ImportRecord {
  const value = type === 'BasalMetabolicRate' ? Number(r.basalMetabolicRate?.inWatts) : Number(r.mass?.inKilograms);
  return { kind: 'composition', externalId: ext(r.metadata), origin: origin(r.metadata), at: hcTime(r.time, r.zoneOffset), composition: COMPOSITION_OF[type], value };
}

export type SleepVitals = Extract<ImportRecord, { kind: 'sleep' }>['vitals'];

export function sleepFromHc(r: HcInterval & { stages?: { startTime: string; endTime: string; stage: number }[] }, vitals: SleepVitals): ImportRecord {
  const so = r.startZoneOffset ?? null;
  const eo = r.endZoneOffset ?? so;
  return {
    kind: 'sleep',
    externalId: ext(r.metadata),
    origin: origin(r.metadata),
    startAt: hcTime(r.startTime, so),
    endAt: hcTime(r.endTime, eo),
    segments: (r.stages ?? []).map((g) => ({ start: new Date(g.startTime).toISOString(), end: new Date(g.endTime).toISOString(), stage: HC_STAGE[g.stage] ?? 'asleep' })),
    vitals,
  };
}

export function cycleFromHc(r: HcInstant & { flow?: number }): ImportRecord {
  return { kind: 'cycle', externalId: ext(r.metadata), origin: origin(r.metadata), day: hcTime(r.time, r.zoneOffset).slice(0, 10), flow: HC_FLOW[r.flow ?? 0] ?? 'unspecified' };
}

/** A sleep's period (2.8): from its first to its last sleep stage; the session itself when it has no sleep stage. */
export function sleepPeriod(r: HcInterval & { stages?: { startTime: string; endTime: string; stage: number }[] }): [Date, Date] {
  const asleep = (r.stages ?? []).filter((g) => {
    const s = HC_STAGE[g.stage];
    return s !== 'awake' && s !== 'out_of_bed';
  });
  if (!asleep.length) return [new Date(r.startTime), new Date(r.endTime)];
  return [new Date(Math.min(...asleep.map((g) => Date.parse(g.startTime)))), new Date(Math.max(...asleep.map((g) => Date.parse(g.endTime))))];
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/**
 * A night's vitals from the source's samples inside its sleep period (2.8 metric definitions): lowest
 * 5-minute average heart rate, mean RMSSD, mean breathing rate, mean and lowest SpO2 (Health Connect
 * gives a percentage), mean skin temperature change. Absent when the source wrote none.
 */
export function vitalsFrom(o: { hrBuckets: readonly number[]; hrv: readonly number[]; respiratory: readonly number[]; spo2Percent: readonly number[]; skinDeltaC: readonly number[] }): SleepVitals {
  const out: SleepVitals = [];
  const hr = o.hrBuckets.filter((x) => x > 0);
  if (hr.length) out.push({ vitalId: 'min_hr_5m', value: Math.min(...hr) });
  const hrv = mean(o.hrv);
  if (hrv != null) out.push({ vitalId: 'hrv_rmssd', value: hrv });
  const resp = mean(o.respiratory);
  if (resp != null) out.push({ vitalId: 'respiratory_rate', value: resp });
  const spo2 = mean(o.spo2Percent);
  if (spo2 != null) {
    out.push({ vitalId: 'spo2_avg', value: spo2 / 100 });
    out.push({ vitalId: 'spo2_min', value: Math.min(...o.spo2Percent) / 100 });
  }
  const skin = mean(o.skinDeltaC);
  if (skin != null) out.push({ vitalId: 'skin_temp_delta', value: skin });
  return out;
}

/** Our nutrient keys to Health Connect's NutritionRecord fields (masses in grams there). */
const NUTRITION_FIELDS: Record<string, { field: string; toGrams: number }> = {
  protein_g: { field: 'protein', toGrams: 1 },
  fat_g: { field: 'totalFat', toGrams: 1 },
  saturated_fat_g: { field: 'saturatedFat', toGrams: 1 },
  monounsaturated_fat_g: { field: 'monounsaturatedFat', toGrams: 1 },
  polyunsaturated_fat_g: { field: 'polyunsaturatedFat', toGrams: 1 },
  trans_fat_g: { field: 'transFat', toGrams: 1 },
  cholesterol_mg: { field: 'cholesterol', toGrams: 1e-3 },
  carbohydrate_g: { field: 'totalCarbohydrate', toGrams: 1 },
  sugars_g: { field: 'sugar', toGrams: 1 },
  fibre_g: { field: 'dietaryFiber', toGrams: 1 },
  sodium_mg: { field: 'sodium', toGrams: 1e-3 },
  potassium_mg: { field: 'potassium', toGrams: 1e-3 },
  calcium_mg: { field: 'calcium', toGrams: 1e-3 },
  iron_mg: { field: 'iron', toGrams: 1e-3 },
  magnesium_mg: { field: 'magnesium', toGrams: 1e-3 },
  phosphorus_mg: { field: 'phosphorus', toGrams: 1e-3 },
  zinc_mg: { field: 'zinc', toGrams: 1e-3 },
  copper_mg: { field: 'copper', toGrams: 1e-3 },
  manganese_mg: { field: 'manganese', toGrams: 1e-3 },
  selenium_ug: { field: 'selenium', toGrams: 1e-6 },
  iodine_ug: { field: 'iodine', toGrams: 1e-6 },
  vitamin_a_ug: { field: 'vitaminA', toGrams: 1e-6 },
  vitamin_c_mg: { field: 'vitaminC', toGrams: 1e-3 },
  vitamin_d_ug: { field: 'vitaminD', toGrams: 1e-6 },
  vitamin_e_mg: { field: 'vitaminE', toGrams: 1e-3 },
  vitamin_k_ug: { field: 'vitaminK', toGrams: 1e-6 },
  thiamin_mg: { field: 'thiamin', toGrams: 1e-3 },
  riboflavin_mg: { field: 'riboflavin', toGrams: 1e-3 },
  niacin_mg: { field: 'niacin', toGrams: 1e-3 },
  pantothenic_acid_mg: { field: 'pantothenicAcid', toGrams: 1e-3 },
  vitamin_b6_mg: { field: 'vitaminB6', toGrams: 1e-3 },
  biotin_ug: { field: 'biotin', toGrams: 1e-6 },
  folate_ug: { field: 'folate', toGrams: 1e-6 },
  vitamin_b12_ug: { field: 'vitaminB12', toGrams: 1e-6 },
  caffeine_mg: { field: 'caffeine', toGrams: 1e-3 },
};

/**
 * A row's UTC offset as Health Connect's ZoneOffset (the library's `{ id, totalSeconds }`): every row
 * keeps the offset it was entered at, and a record written without one shows in the reader's own zone.
 */
export function hcZone(iso: string): { id: string; totalSeconds: number } {
  const min = offsetOf(iso);
  const abs = Math.abs(min);
  const id = min === 0 ? 'Z' : `${min < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
  return { id, totalSeconds: min * 60 };
}

/** Health Connect's write shape for one of our rows, at the row's own offset; `span` is how long a moment's record lasts (IMPORT.writeSpanMs). */
export function toHc(r: WriteRecord, span: number): Record<string, unknown> {
  const meta = { clientRecordId: r.id, clientRecordVersion: r.version };
  const interval = (start: string, end: string) => ({
    startTime: canonicalInstant(start),
    startZoneOffset: hcZone(start),
    endTime: canonicalInstant(end),
    endZoneOffset: hcZone(end),
  });
  /** A moment as a short interval, ending at the same offset. */
  const moment = (iso: string) => ({ ...interval(iso, iso), endTime: new Date(Date.parse(iso) + span).toISOString() });
  switch (r.kind) {
    case 'food': {
      const out: Record<string, unknown> = { recordType: 'Nutrition', ...moment(r.at), name: r.name, mealType: 0, metadata: meta };
      if (r.values.energy_j != null) out.energy = { value: r.values.energy_j / KCAL, unit: 'kilocalories' };
      for (const [k, f] of Object.entries(NUTRITION_FIELDS)) {
        const v = r.values[k];
        if (v != null) out[f.field] = { value: v * f.toGrams, unit: 'grams' };
      }
      return out;
    }
    case 'water':
      return { recordType: 'Hydration', ...moment(r.at), volume: { value: r.volumeM3 * 1000, unit: 'liters' }, metadata: meta };
    case 'weight':
      return { recordType: 'Weight', time: canonicalInstant(r.at), zoneOffset: hcZone(r.at), weight: { value: r.massKg, unit: 'kilograms' }, metadata: meta };
    case 'sleep':
      return {
        recordType: 'SleepSession',
        ...interval(r.startAt, r.endAt),
        stages: r.segments.map((g) => ({ startTime: canonicalInstant(g.start), endTime: canonicalInstant(g.end), stage: HC_STAGE_OUT[g.stage] ?? 2 })),
        metadata: meta,
      };
  }
}

/** Our stages back to STAGE_TYPE_*. */
const HC_STAGE_OUT: Record<string, number> = { awake: 1, asleep: 2, out_of_bed: 3, light: 4, deep: 5, rem: 6 };

/** Health Connect's record type(s) behind each kind Swole writes. */
export const HC_WRITE_TYPE = { food: 'Nutrition', water: 'Hydration', weight: 'Weight', sleep: 'SleepSession' } as const;
