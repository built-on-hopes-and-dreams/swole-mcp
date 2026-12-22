/**
 * Apple Health samples to Swole's import records, and nights out of sleep-analysis samples (lifestyle
 * 2.8, O-7). Pure: no native module, so it is tested in Node. Apple Health keeps no time zone with a
 * sample, so a time is written at the phone's offset at that instant. Values are HealthKit's
 * (HKCategoryValueSleepAnalysis, HKCategoryValueMenstrualFlow).
 */
import { SLEEP, isoAtOffset, type ImportRecord } from '@swole/shared';
import { phoneOffsetAt } from './store';

export interface HkSample {
  uuid: string;
  startDate: Date;
  endDate: Date;
  sourceRevision: { source: { bundleIdentifier: string; name: string } };
}

export const hkTime = (d: Date) => isoAtOffset(d.toISOString(), phoneOffsetAt(d.getTime()));
const origin = (s: HkSample) => s.sourceRevision.source.bundleIdentifier;

export function weightFromHk(s: HkSample & { quantity: number }): ImportRecord {
  return { kind: 'weight', externalId: s.uuid, origin: origin(s), at: hkTime(s.startDate), massKg: s.quantity, method: 'scale' };
}

/** HealthKit gives body fat as a fraction ('%' unit reads 0.18 for 18 %). */
export function bodyFatFromHk(s: HkSample & { quantity: number }): ImportRecord {
  return { kind: 'body_fat', externalId: s.uuid, origin: origin(s), at: hkTime(s.startDate), fraction: s.quantity, method: 'scale' };
}

export function leanMassFromHk(s: HkSample & { quantity: number }): ImportRecord {
  return { kind: 'composition', externalId: s.uuid, origin: origin(s), at: hkTime(s.startDate), composition: 'lean_mass', value: s.quantity };
}

/** HKCategoryValueMenstrualFlow: unspecified 1, light 2, medium 3, heavy 4, none 5 (no flow: nothing to mark). */
export function cycleFromHk(s: HkSample & { value: number }): ImportRecord | null {
  const flow = ({ 1: 'unspecified', 2: 'light', 3: 'medium', 4: 'heavy' } as const)[s.value as 1 | 2 | 3 | 4];
  return flow ? { kind: 'cycle', externalId: s.uuid, origin: origin(s), day: hkTime(s.startDate).slice(0, 10), flow } : null;
}

/** HKCategoryValueSleepAnalysis: inBed 0, asleepUnspecified 1, awake 2, asleepCore 3, asleepDeep 4, asleepREM 5. Core sleep is light sleep. */
const HK_STAGE: Record<number, Extract<ImportRecord, { kind: 'sleep' }>['segments'][number]['stage']> = { 1: 'asleep', 2: 'awake', 3: 'light', 4: 'deep', 5: 'rem' };
export const IN_BED = 0;

export interface Night {
  /** The in-bed sample's id, else the first stage's: the night's id at its source. */
  externalId: string;
  /**
   * The night's other sample ids: a night rebuilt when an earlier stage arrives, or when two runs join
   * or an in-bed sample comes, was imported before under one of these, and that row is replaced.
   */
  replaces: string[];
  origin: string;
  label: string;
  start: Date;
  end: Date;
  stages: { start: Date; end: Date; stage: Extract<ImportRecord, { kind: 'sleep' }>['segments'][number]['stage'] }[];
}

/**
 * Apple Health has no sleep session, only samples: each in-bed sample and the stages inside it are one
 * night; stages from a source that wrote no in-bed sample make one night per unbroken run (each stage
 * starting where the last ended or before). Per source: two sources never share a night.
 */
export function nightsFromHk(samples: readonly (HkSample & { value: number })[]): Night[] {
  const nights: Night[] = [];
  const bySource = new Map<string, (HkSample & { value: number })[]>();
  for (const s of samples) bySource.set(origin(s), [...(bySource.get(origin(s)) ?? []), s]);
  for (const [src, list] of bySource) {
    const sorted = [...list].sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
    const beds = sorted.filter((s) => s.value === IN_BED);
    const stages = sorted.filter((s) => s.value !== IN_BED && HK_STAGE[s.value]);
    const label = sorted[0]!.sourceRevision.source.name;
    const used = new Set<string>();
    for (const b of beds) {
      const inside = stages.filter((g) => g.startDate >= b.startDate && g.endDate <= b.endDate);
      inside.forEach((g) => used.add(g.uuid));
      nights.push({ externalId: b.uuid, replaces: inside.map((g) => g.uuid), origin: src, label, start: b.startDate, end: b.endDate, stages: inside.map((g) => ({ start: g.startDate, end: g.endDate, stage: HK_STAGE[g.value]! })) });
    }
    let run: Night | null = null;
    for (const g of stages.filter((x) => !used.has(x.uuid))) {
      if (run && g.startDate.getTime() <= run.end.getTime()) {
        run.stages.push({ start: g.startDate, end: g.endDate, stage: HK_STAGE[g.value]! });
        run.replaces.push(g.uuid);
        if (g.endDate > run.end) run.end = g.endDate;
        continue;
      }
      if (run) nights.push(run);
      run = { externalId: g.uuid, replaces: [], origin: src, label, start: g.startDate, end: g.endDate, stages: [{ start: g.startDate, end: g.endDate, stage: HK_STAGE[g.value]! }] };
    }
    if (run) nights.push(run);
  }
  return nights;
}

/** A night's period (2.8): its first to last sleep stage, else the whole night. */
export function nightPeriod(n: Night): [Date, Date] {
  const asleep = n.stages.filter((g) => g.stage !== 'awake' && g.stage !== 'out_of_bed');
  if (!asleep.length) return [n.start, n.end];
  return [new Date(Math.min(...asleep.map((g) => g.start.getTime()))), new Date(Math.max(...asleep.map((g) => g.end.getTime())))];
}

/** Average heart rate per 5-minute bucket from the start of the period (SLEEP.hrBucketS), over the samples inside it. */
export function bucketAverages(samples: readonly { at: Date; bpm: number }[], from: Date, to: Date): number[] {
  const size = SLEEP.hrBucketS * 1000;
  const buckets = new Map<number, number[]>();
  for (const s of samples) {
    const t = s.at.getTime();
    if (t < from.getTime() || t > to.getTime()) continue;
    const k = Math.floor((t - from.getTime()) / size);
    buckets.set(k, [...(buckets.get(k) ?? []), s.bpm]);
  }
  return [...buckets.values()].map((xs) => xs.reduce((a, b) => a + b, 0) / xs.length);
}

export function sleepFromNight(n: Night, vitals: Extract<ImportRecord, { kind: 'sleep' }>['vitals']): ImportRecord {
  return {
    kind: 'sleep',
    externalId: n.externalId,
    origin: n.origin,
    startAt: hkTime(n.start),
    endAt: hkTime(n.end),
    segments: n.stages.map((g) => ({ start: g.start.toISOString(), end: g.end.toISOString(), stage: g.stage })),
    vitals,
  };
}

/** Our nutrient keys to HealthKit dietary types and the unit each value is written in. */
export const HK_DIETARY: Record<string, { id: string; unit: string; factor: number }> = {
  protein_g: { id: 'HKQuantityTypeIdentifierDietaryProtein', unit: 'g', factor: 1 },
  fat_g: { id: 'HKQuantityTypeIdentifierDietaryFatTotal', unit: 'g', factor: 1 },
  saturated_fat_g: { id: 'HKQuantityTypeIdentifierDietaryFatSaturated', unit: 'g', factor: 1 },
  monounsaturated_fat_g: { id: 'HKQuantityTypeIdentifierDietaryFatMonounsaturated', unit: 'g', factor: 1 },
  polyunsaturated_fat_g: { id: 'HKQuantityTypeIdentifierDietaryFatPolyunsaturated', unit: 'g', factor: 1 },
  cholesterol_mg: { id: 'HKQuantityTypeIdentifierDietaryCholesterol', unit: 'mg', factor: 1 },
  carbohydrate_g: { id: 'HKQuantityTypeIdentifierDietaryCarbohydrates', unit: 'g', factor: 1 },
  sugars_g: { id: 'HKQuantityTypeIdentifierDietarySugar', unit: 'g', factor: 1 },
  fibre_g: { id: 'HKQuantityTypeIdentifierDietaryFiber', unit: 'g', factor: 1 },
  sodium_mg: { id: 'HKQuantityTypeIdentifierDietarySodium', unit: 'mg', factor: 1 },
  potassium_mg: { id: 'HKQuantityTypeIdentifierDietaryPotassium', unit: 'mg', factor: 1 },
  calcium_mg: { id: 'HKQuantityTypeIdentifierDietaryCalcium', unit: 'mg', factor: 1 },
  iron_mg: { id: 'HKQuantityTypeIdentifierDietaryIron', unit: 'mg', factor: 1 },
  magnesium_mg: { id: 'HKQuantityTypeIdentifierDietaryMagnesium', unit: 'mg', factor: 1 },
  phosphorus_mg: { id: 'HKQuantityTypeIdentifierDietaryPhosphorus', unit: 'mg', factor: 1 },
  zinc_mg: { id: 'HKQuantityTypeIdentifierDietaryZinc', unit: 'mg', factor: 1 },
  copper_mg: { id: 'HKQuantityTypeIdentifierDietaryCopper', unit: 'mg', factor: 1 },
  manganese_mg: { id: 'HKQuantityTypeIdentifierDietaryManganese', unit: 'mg', factor: 1 },
  selenium_ug: { id: 'HKQuantityTypeIdentifierDietarySelenium', unit: 'mcg', factor: 1 },
  iodine_ug: { id: 'HKQuantityTypeIdentifierDietaryIodine', unit: 'mcg', factor: 1 },
  vitamin_a_ug: { id: 'HKQuantityTypeIdentifierDietaryVitaminA', unit: 'mcg', factor: 1 },
  vitamin_c_mg: { id: 'HKQuantityTypeIdentifierDietaryVitaminC', unit: 'mg', factor: 1 },
  vitamin_d_ug: { id: 'HKQuantityTypeIdentifierDietaryVitaminD', unit: 'mcg', factor: 1 },
  vitamin_e_mg: { id: 'HKQuantityTypeIdentifierDietaryVitaminE', unit: 'mg', factor: 1 },
  vitamin_k_ug: { id: 'HKQuantityTypeIdentifierDietaryVitaminK', unit: 'mcg', factor: 1 },
  thiamin_mg: { id: 'HKQuantityTypeIdentifierDietaryThiamin', unit: 'mg', factor: 1 },
  riboflavin_mg: { id: 'HKQuantityTypeIdentifierDietaryRiboflavin', unit: 'mg', factor: 1 },
  niacin_mg: { id: 'HKQuantityTypeIdentifierDietaryNiacin', unit: 'mg', factor: 1 },
  pantothenic_acid_mg: { id: 'HKQuantityTypeIdentifierDietaryPantothenicAcid', unit: 'mg', factor: 1 },
  vitamin_b6_mg: { id: 'HKQuantityTypeIdentifierDietaryVitaminB6', unit: 'mg', factor: 1 },
  biotin_ug: { id: 'HKQuantityTypeIdentifierDietaryBiotin', unit: 'mcg', factor: 1 },
  folate_ug: { id: 'HKQuantityTypeIdentifierDietaryFolate', unit: 'mcg', factor: 1 },
  vitamin_b12_ug: { id: 'HKQuantityTypeIdentifierDietaryVitaminB12', unit: 'mcg', factor: 1 },
  caffeine_mg: { id: 'HKQuantityTypeIdentifierDietaryCaffeine', unit: 'mg', factor: 1 },
};
export const HK_ENERGY = 'HKQuantityTypeIdentifierDietaryEnergyConsumed';

/** Our stages back to HKCategoryValueSleepAnalysis (core sleep for light). */
export const HK_STAGE_OUT: Record<string, number> = { asleep: 1, awake: 2, light: 3, deep: 4, rem: 5, out_of_bed: 2 };

/** HealthKit's sync identifier for one of our rows' samples: a save with a higher version replaces the sample. */
export const syncId = (rowId: string, part?: string) => (part ? `${rowId}:${part}` : rowId);
