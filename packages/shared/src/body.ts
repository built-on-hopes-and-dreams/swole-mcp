/**
 * Body vocabularies (lifestyle 1.6, 2.7). Each list is a lookup table in Postgres
 * (`npm run db:lookups`). Ids are stored in rows: never rename one.
 */
import type { ResolvedUnits, UnitId } from './units.ts';

/** How a body-fat reading was taken; methods disagree, so charts filter by it (B-3). */
export const BODY_FAT_METHODS = ['scale', 'bia', 'dexa', 'calipers', 'navy', 'estimate'] as const;
export type BodyFatMethod = (typeof BODY_FAT_METHODS)[number];

/** Imported composition series and the quantity each value is in (B-3): masses in kg, BMR in W. */
export const COMPOSITION_KINDS = [
  { id: 'lean_mass', quantity: 'body_mass' },
  { id: 'bone_mass', quantity: 'body_mass' },
  { id: 'body_water', quantity: 'body_mass' },
  { id: 'bmr', quantity: 'power' },
] as const;

/**
 * What can be measured on a body, in display order (ADR 0073): the lookup `app.measurement_kinds`. Every
 * reading of any of them is a row of `app.body_measurements`, its value in the quantity's SI unit, so a new
 * kind is a line here and nothing else. `sided`: measured left and right; `posed`: relaxed and flexed.
 * `essential`: what workouts and targets need too, so onboarding asks for it and it needs no health-data notice.
 * `shownAs`: the unit it is read in when its quantity's is another (a height in inches reads as feet and inches).
 */
export interface MeasurementKind {
  id: string;
  label: string;
  quantity: 'body_mass' | 'body_length';
  min: number;
  max: number;
  sided: boolean;
  posed: boolean;
  essential?: boolean;
  shownAs?: Partial<Record<UnitId, UnitId>>;
}
const tape = <const I extends string>(id: I, label: string, o: { sided?: boolean; posed?: boolean } = {}) =>
  ({ id, label, quantity: 'body_length', min: 0.001, max: 3, sided: o.sided ?? false, posed: o.posed ?? false }) as const;
export const BODY_MEASUREMENTS = [
  { id: 'weight', label: 'Weight', quantity: 'body_mass', min: 20, max: 400, sided: false, posed: false, essential: true },
  { id: 'height', label: 'Height', quantity: 'body_length', min: 0.5, max: 2.75, sided: false, posed: false, essential: true, shownAs: { in: 'ft_in' } },
  tape('neck', 'Neck'),
  tape('shoulders', 'Shoulders'),
  tape('chest', 'Chest'),
  tape('upper_arm', 'Upper arm', { sided: true, posed: true }),
  tape('forearm', 'Forearm'),
  tape('waist_navel', 'Waist at navel'),
  tape('waist_narrowest', 'Waist at narrowest'),
  tape('hips', 'Hips'),
  tape('thigh', 'Thigh', { sided: true }),
  tape('calf', 'Calf', { sided: true }),
] as const satisfies readonly MeasurementKind[];
export type MeasurementKindId = (typeof BODY_MEASUREMENTS)[number]['id'];
export const measurementKind = (id: string): MeasurementKind => {
  const k = BODY_MEASUREMENTS.find((m) => m.id === id);
  if (!k) throw new Error(`No measurement called ${id}`);
  return k;
};
/** What a tape measures: everything but the scale's reading and the height. */
export const TAPE_MEASUREMENTS: readonly MeasurementKind[] = BODY_MEASUREMENTS.filter((m) => !('essential' in m));
/** The unit a measurement is read and typed in. */
export function measurementUnit(id: string, units: ResolvedUnits): UnitId {
  const k = measurementKind(id);
  const unit = units[k.quantity];
  return k.shownAs?.[unit] ?? unit;
}
/** Whether a value can be one: the same range the database holds (`app.check_measurement_range`). */
export const measurementInRange = (id: string, value: number): boolean => value >= measurementKind(id).min && value <= measurementKind(id).max;

/** Progress photo poses (B-4). */
export const PHOTO_POSES = ['front', 'side', 'back'] as const;

/** Cycle marker flows (B-7, Health Connect MenstruationFlowRecord plus spotting and unspecified). */
export const CYCLE_FLOWS = ['spotting', 'light', 'medium', 'heavy', 'unspecified'] as const;
