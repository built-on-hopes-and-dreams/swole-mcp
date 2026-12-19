/**
 * Body vocabularies (lifestyle 1.6, 2.7). Each list is a lookup table in Postgres
 * (`npm run db:lookups`). Ids are stored in rows: never rename one.
 */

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

/** Tape sites (B-2), in display order. `sided`: measured left and right; `posed`: relaxed and flexed. */
export const MEASUREMENT_SITES = [
  { id: 'neck', label: 'Neck', sided: false, posed: false },
  { id: 'shoulders', label: 'Shoulders', sided: false, posed: false },
  { id: 'chest', label: 'Chest', sided: false, posed: false },
  { id: 'upper_arm', label: 'Upper arm', sided: true, posed: true },
  { id: 'forearm', label: 'Forearm', sided: false, posed: false },
  { id: 'waist_navel', label: 'Waist at navel', sided: false, posed: false },
  { id: 'waist_narrowest', label: 'Waist at narrowest', sided: false, posed: false },
  { id: 'hips', label: 'Hips', sided: false, posed: false },
  { id: 'thigh', label: 'Thigh', sided: true, posed: false },
  { id: 'calf', label: 'Calf', sided: true, posed: false },
] as const;

/** Progress photo poses (B-4). */
export const PHOTO_POSES = ['front', 'side', 'back'] as const;

/** Cycle marker flows (B-7, Health Connect MenstruationFlowRecord plus spotting and unspecified). */
export const CYCLE_FLOWS = ['spotting', 'light', 'medium', 'heavy', 'unspecified'] as const;
