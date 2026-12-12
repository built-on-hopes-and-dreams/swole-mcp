import { hasMetricKind, type MetricDef } from "../metrics";
import { BODYWEIGHT_REPS } from "./metric-presets";

/**
 * Cited body-mass load fractions.
 *
 * Three source classes:
 * 1. Measured limb load as %BM (force plate / dynamometer).
 * 2. System mass = body mass (hang 1RM, squat/jump-squat power). Use 1.0.
 *    Not peak GRF > 1 and not internal joint-reaction 4–7× BM.
 * 3. Nearest published sibling, documented here — never a silent `return 1`.
 *
 * One primary citation per variant. When a paper reports up and down %BM,
 * use the arithmetic mean (Suprak).
 */
export type LoadFractionSourceClass =
  | "measured-limb"
  | "system-mass"
  | "nearest-sibling";

export type LoadFractionSourceId =
  | "suprak-2011-traditional"
  | "suprak-2011-knee"
  | "ebben-2011-he-30"
  | "ebben-2011-fe-30"
  | "ebben-2011-fe-60"
  | "erman-2023-trx-push"
  | "erman-2023-trx-row"
  | "melrose-2015-75deg"
  | "johnson-2009-hang"
  | "dugan-2004-system-mass";

export type LoadFractionSource = {
  id: LoadFractionSourceId;
  class: LoadFractionSourceClass;
  fraction: number;
  citation: string;
};

export const LOAD_FRACTION_SOURCES: Record<
  LoadFractionSourceId,
  LoadFractionSource
> = {
  "suprak-2011-traditional": {
    id: "suprak-2011-traditional",
    class: "measured-limb",
    fraction: 0.72,
    citation:
      "Suprak DN, Dawes J, Stephenson MD. J Strength Cond Res. 2011;25(2):497–503. Traditional push-up up 69.16% / down 75.04% BM → mean 0.72. DOI 10.1519/JSC.0b013e3181bde2cf. Gouvali & Boudolos 2005 is related work — not blended.",
  },
  "suprak-2011-knee": {
    id: "suprak-2011-knee",
    class: "measured-limb",
    fraction: 0.58,
    citation:
      "Suprak DN, Dawes J, Stephenson MD. J Strength Cond Res. 2011;25(2):497–503. Modified (knee) push-up 53.56% / 61.80% BM → mean 0.58.",
  },
  "ebben-2011-he-30": {
    id: "ebben-2011-he-30",
    class: "measured-limb",
    fraction: 0.55,
    citation:
      "Ebben WP et al. J Strength Cond Res. 2011;25(10):2891–2894. Hands elevated 30.48 cm peak GRF coefficient 0.55. Unspecified box height uses this 30.48 cm condition. DOI 10.1519/JSC.0b013e31820c8587.",
  },
  "ebben-2011-fe-30": {
    id: "ebben-2011-fe-30",
    class: "measured-limb",
    fraction: 0.7,
    citation:
      "Ebben WP et al. J Strength Cond Res. 2011;25(10):2891–2894. Feet elevated 30.48 cm peak GRF coefficient 0.70.",
  },
  "ebben-2011-fe-60": {
    id: "ebben-2011-fe-60",
    class: "measured-limb",
    fraction: 0.74,
    citation:
      "Ebben WP et al. J Strength Cond Res. 2011;25(10):2891–2894. Feet elevated 60.96 cm peak GRF coefficient 0.74. Also the nearest JSCR kinetic to a high-hip / pike press.",
  },
  "erman-2023-trx-push": {
    id: "erman-2023-trx-push",
    class: "measured-limb",
    fraction: 0.7,
    citation:
      "Erman B et al. PLoS One. 2023;18(9):e0291608. Isotonic TRX push-up feet-on-ground arms %BW 70.11 ± 1.52. DOI 10.1371/journal.pone.0291608.",
  },
  "erman-2023-trx-row": {
    id: "erman-2023-trx-row",
    class: "measured-limb",
    fraction: 0.73,
    citation:
      "Erman B et al. PLoS One. 2023;18(9):e0291608. Isotonic TRX inverted-row feet-on-ground arms %BW 73.38 ± 1.85.",
  },
  "melrose-2015-75deg": {
    id: "melrose-2015-75deg",
    class: "measured-limb",
    fraction: 0.79,
    citation:
      "Melrose D, Dawes J. J Athl Enhancement. 2015;4:1–5. Dynamometer %BM at 75° from vertical = 79.38 ± 2.14%. DOI 10.4172/2324-9080.1000184. Catalog default inverted row is near-horizontal (Fenwick 2009 protocol); Fenwick did not publish %BM.",
  },
  "johnson-2009-hang": {
    id: "johnson-2009-hang",
    class: "system-mass",
    fraction: 1,
    citation:
      "Johnson D et al. J Strength Cond Res. 2009;23(3):1022–1028. PUmax = body mass ± external load. Not Emerson 2014 peak 1.51 BW.",
  },
  "dugan-2004-system-mass": {
    id: "dugan-2004-system-mass",
    class: "system-mass",
    fraction: 1,
    citation:
      "Dugan EL et al. J Strength Cond Res. 2004;18(3):668–674. Jump/squat power must include body mass as system load. Unloaded squat/lunge/calf-raise/bridge system mass = BM. Not squat knee JRF ~4.5 BW or lunge peak vGRF 1.43 BW.",
  },
};

export type LoadFractionAssignment = {
  fraction: number;
  sourceId: LoadFractionSourceId;
};

function sourceAssignment(id: LoadFractionSourceId): LoadFractionAssignment {
  const source = LOAD_FRACTION_SOURCES[id];
  return { fraction: source.fraction, sourceId: id };
}

function metricsEqual(
  left: readonly MetricDef[],
  right: readonly MetricDef[],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (metric, index) =>
        metric.key === right[index]?.key && metric.kind === right[index]?.kind,
    )
  );
}

const PUSH_UP = /push[-\s]?ups?\b/i;
const KNEE_PUSH = /\b(knee|kneeling|modified)\b/i;
const PIKE = /\bpike\b/i;
const HANDSTAND = /\bhandstand\b/i;
const SUSPENDED = /\b(trx|suspended|straps?)\b/i;
const INCLINE_OR_HANDS_UP =
  /\b(incline|hands[-\s]?elevated|hands on)\b/i;
const DECLINE_OR_FEET_UP =
  /\b(decline|feet[-\s]?elevated|feet on)\b/i;
const HIGH_FEET =
  /\b(high|60(?:\.96)?\s*cm)\b/i;
const INVERTED_ROW =
  /inverted row|bodyweight (?:mid )?row|australian/i;
const SUSPENDED_ROW = /\bsuspended row\b/i;
const BENCH_DIP = /\bbench\b.*\bdips?\b|\bdips?\b.*\bbench\b/i;
const PULL_HANG =
  /\b(pull[-\s]?ups?|pullups?|chin[-\s]?ups?|muscle[-\s]?ups?)\b|\bchins\b|mixed grip chin|gorilla chin|sternum chins/i;
const DIP = /\bdips?\b/i;
const DIP_EXCLUDE = /\b(machine|jerk)\b/i;
const LOWER_BODY =
  /\b(split squats?|lunges?|calf raises?|glute bridges?|hip bridges?|butt lift \(bridge\))\b|\bsquats?\b/i;

function isPushUp(name: string): boolean {
  return PUSH_UP.test(name);
}

function isDipName(name: string): boolean {
  return DIP.test(name) && !DIP_EXCLUDE.test(name);
}

function isPullHangName(name: string): boolean {
  return PULL_HANG.test(name);
}

function isInvertedRowName(name: string): boolean {
  return INVERTED_ROW.test(name) || SUSPENDED_ROW.test(name);
}

/**
 * Name implies a second fulcrum that must be matched explicitly.
 * A miss is a test failure, not system-mass 1.0.
 */
export function impliesSecondFulcrum(name: string): boolean {
  if (isPushUp(name) || isInvertedRowName(name) || isDipName(name)) {
    return (
      KNEE_PUSH.test(name) ||
      PIKE.test(name) ||
      INCLINE_OR_HANDS_UP.test(name) ||
      DECLINE_OR_FEET_UP.test(name) ||
      SUSPENDED.test(name) ||
      BENCH_DIP.test(name) ||
      /\binverted\b/i.test(name)
    );
  }
  return false;
}

function matchCitedFamily(name: string): LoadFractionAssignment | undefined {
  if (HANDSTAND.test(name)) {
    return sourceAssignment("johnson-2009-hang");
  }
  if (isPushUp(name)) {
    if (KNEE_PUSH.test(name)) {
      return sourceAssignment("suprak-2011-knee");
    }
    if (PIKE.test(name)) {
      return sourceAssignment("ebben-2011-fe-60");
    }
    if (SUSPENDED.test(name)) {
      return sourceAssignment("erman-2023-trx-push");
    }
    if (INCLINE_OR_HANDS_UP.test(name)) {
      return sourceAssignment("ebben-2011-he-30");
    }
    if (DECLINE_OR_FEET_UP.test(name)) {
      if (HIGH_FEET.test(name)) {
        return sourceAssignment("ebben-2011-fe-60");
      }
      return sourceAssignment("ebben-2011-fe-30");
    }
    return sourceAssignment("suprak-2011-traditional");
  }
  if (isInvertedRowName(name)) {
    if (SUSPENDED.test(name) || SUSPENDED_ROW.test(name)) {
      return sourceAssignment("erman-2023-trx-row");
    }
    return sourceAssignment("melrose-2015-75deg");
  }
  if (BENCH_DIP.test(name)) {
    return sourceAssignment("ebben-2011-he-30");
  }
  if (isPullHangName(name)) {
    return sourceAssignment("johnson-2009-hang");
  }
  if (isDipName(name)) {
    return sourceAssignment("johnson-2009-hang");
  }
  return undefined;
}

export function isBodyweightRepsMetrics(
  metrics: readonly MetricDef[],
): boolean {
  return metricsEqual(metrics, BODYWEIGHT_REPS);
}

function isWeightedLiftMetrics(metrics: readonly MetricDef[]): boolean {
  return (
    hasMetricKind(metrics, "weight") &&
    hasMetricKind(metrics, "count") &&
    !hasMetricKind(metrics, "duration")
  );
}

/** BODYWEIGHT_REPS strength items and weighted hang/dip variants. */
export function requiresCitedLoadFraction(input: {
  name: string;
  metrics: readonly MetricDef[];
}): boolean {
  if (isBodyweightRepsMetrics(input.metrics)) {
    return true;
  }
  if (!isWeightedLiftMetrics(input.metrics)) {
    return false;
  }
  return isPullHangName(input.name) || isDipName(input.name);
}

/**
 * Cited assignment for a catalogue name. Unmatched BODYWEIGHT_REPS leftovers
 * inherit Dugan/Johnson system-mass 1.0 only when the name does not imply a
 * second fulcrum. Second-fulcrum misses return undefined (test failure).
 */
export function loadFractionAssignment(input: {
  name: string;
  metrics: readonly MetricDef[];
}): LoadFractionAssignment | undefined {
  const bodyweightReps = isBodyweightRepsMetrics(input.metrics);
  const weightedLift = isWeightedLiftMetrics(input.metrics);
  const cited = matchCitedFamily(input.name);
  if (cited != null) {
    if (bodyweightReps || weightedLift) {
      return cited;
    }
    return undefined;
  }

  if (!bodyweightReps) {
    return undefined;
  }
  if (LOWER_BODY.test(input.name)) {
    return sourceAssignment("dugan-2004-system-mass");
  }
  if (impliesSecondFulcrum(input.name)) {
    return undefined;
  }
  return sourceAssignment("dugan-2004-system-mass");
}

export function loadFractionOf(input: {
  name: string;
  metrics: readonly MetricDef[];
}): number | undefined {
  return loadFractionAssignment(input)?.fraction;
}
