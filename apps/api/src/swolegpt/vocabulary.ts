/** SwoleGPT's words for what a set measures and for muscles, and Swole's for the same (docs/features/swolegpt-import.md). */
import type { MetricId, MuscleSlug } from '@swole/shared';

/**
 * What a number in a set can measure. `column` is Swole's; null for what Swole keeps no column of, whose numbers go in the
 * set's note as `say` puts them. A weight is added weight on an exercise that lifts the body (columnOf in training.ts).
 */
export const MEASURED_KINDS = {
  weight: { column: 'load', units: ['kg', 'lb'], say: (v: number) => `Weight ${v} kg` },
  count: { column: 'reps', units: [], say: (v: number) => `Reps ${v}` },
  duration: { column: 'duration', units: [], say: (v: number) => `Time ${v} s` },
  distance: { column: 'distance', units: ['m', 'km', 'mi'], say: (v: number) => `Distance ${v} m` },
  degree: { column: null, units: [], say: (v: number) => `Incline ${v}%` },
  rpe: { column: null, units: [], say: (v: number) => `Effort ${v} of 10` },
  temperature: { column: null, units: [], say: (v: number) => `Temperature ${v} K` },
} as const satisfies Record<string, { column: MetricId | null; units: readonly string[]; say: (v: number) => string }>;
export type MeasuredKind = keyof typeof MEASURED_KINDS;

/** What a column's name means in a template that points at the exercise list and so carries no columns of its own. */
export const LISTED_COLUMNS: ReadonlyMap<string, MeasuredKind> = new Map([
  ['weight', 'weight'],
  ['reps', 'count'],
  ['duration', 'duration'],
  ['distance', 'distance'],
  ['incline', 'degree'],
]);

/** SwoleGPT's 17 first muscle regions, as the muscles it read each of them as itself. "upper-back" and "chest" were wider then than Swole's groups of the same name. */
export const OLD_REGIONS: ReadonlyMap<string, readonly MuscleSlug[]> = new Map<string, readonly MuscleSlug[]>(Object.entries({
  chest: ['upper-chest', 'mid-chest', 'lower-chest', 'pec-minor', 'serratus-anterior', 'subclavius'],
  deltoids: ['front-delt', 'side-delt', 'rear-delt', 'supraspinatus', 'infraspinatus', 'teres-minor', 'subscapularis'],
  'upper-back': ['latissimus-dorsi', 'rhomboid-major', 'rhomboid-minor', 'teres-major'],
  trapezius: ['upper-traps', 'mid-traps', 'lower-traps', 'levator-scapulae'],
  'lower-back': ['iliocostalis-lumborum', 'iliocostalis-thoracis', 'longissimus-thoracis', 'spinalis-thoracis', 'multifidus-lumborum', 'multifidus-thoracis', 'semispinalis-thoracis', 'quadratus-lumborum', 'serratus-posterior-inferior'],
  biceps: ['biceps-long-head', 'biceps-short-head', 'brachialis', 'coracobrachialis'],
  triceps: ['triceps-long-head', 'triceps-lateral-head', 'triceps-medial-head', 'anconeus'],
  forearm: ['brachioradialis', 'pronator-teres-superficial', 'pronator-teres-deep', 'flexor-carpi-radialis', 'flexor-carpi-ulnaris-humeral', 'flexor-carpi-ulnaris-ulnar', 'flexor-digitorum-superficialis-humero-ulnar', 'flexor-digitorum-superficialis-radial', 'flexor-digitorum-profundus', 'flexor-pollicis-longus', 'palmaris-longus', 'pronator-quadratus', 'extensor-carpi-radialis-longus', 'extensor-carpi-radialis-brevis', 'extensor-carpi-ulnaris-ulnar', 'extensor-carpi-ulnaris-humeral', 'extensor-digitorum', 'extensor-digiti-minimi', 'extensor-indicis', 'extensor-pollicis-longus', 'abductor-pollicis-longus', 'supinator'],
  abs: ['rectus-abdominis', 'pyramidalis'],
  obliques: ['external-oblique', 'internal-oblique', 'transversus-abdominis'],
  quadriceps: ['rectus-femoris', 'vastus-lateralis', 'vastus-medialis', 'vastus-intermedius', 'sartorius'],
  hamstring: ['biceps-femoris-long-head', 'biceps-femoris-short-head', 'semitendinosus', 'semimembranosus'],
  gluteal: ['gluteus-maximus'],
  abductors: ['gluteus-medius', 'gluteus-minimus', 'tensor-fasciae-latae'],
  adductors: ['adductor-magnus', 'adductor-longus', 'adductor-brevis', 'adductor-minimus', 'pectineus', 'gracilis'],
  calves: ['gastrocnemius-lateral', 'gastrocnemius-medial', 'soleus', 'fibularis-longus', 'fibularis-brevis', 'fibularis-tertius', 'tibialis-posterior', 'flexor-digitorum-longus', 'flexor-hallucis-longus'],
  tibialis: ['tibialis-anterior', 'extensor-digitorum-longus', 'extensor-hallucis-longus'],
} satisfies Record<string, readonly MuscleSlug[]>));
