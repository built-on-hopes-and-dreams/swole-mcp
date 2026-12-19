/**
 * Sleep vocabularies (lifestyle 1.7, 2.8). Each list is a lookup table in Postgres
 * (`npm run db:lookups`). Ids are stored in rows: never rename one.
 */

/** Segment stages. `asleep`: counts toward total sleep time. A manual night is one `asleep` segment. */
export const SLEEP_STAGES = [
  { id: 'awake', asleep: false },
  { id: 'light', asleep: true },
  { id: 'deep', asleep: true },
  { id: 'rem', asleep: true },
  { id: 'asleep', asleep: true },
  { id: 'out_of_bed', asleep: false },
] as const;

/** Overnight vitals, stored with each value's method; absent = not measured (S-2). */
export const SLEEP_VITALS = [
  { id: 'min_hr_5m', unit: 'bpm' },
  { id: 'hrv_rmssd', unit: 'ms' },
  { id: 'respiratory_rate', unit: '/min' },
  { id: 'spo2_avg', unit: 'ratio' },
  { id: 'spo2_min', unit: 'ratio' },
  { id: 'skin_temp_delta', unit: 'K' },
] as const;

/** Night tags (S-5). `automatic` tags are derived from logged data and never stored, unless the user removes one. */
export const SLEEP_TAGS = [
  { id: 'late_caffeine', automatic: true },
  { id: 'alcohol', automatic: true },
  { id: 'late_meal', automatic: true },
  { id: 'late_training', automatic: true },
  { id: 'stress', automatic: false },
  { id: 'illness', automatic: false },
  { id: 'travel', automatic: false },
  { id: 'screens', automatic: false },
] as const;
