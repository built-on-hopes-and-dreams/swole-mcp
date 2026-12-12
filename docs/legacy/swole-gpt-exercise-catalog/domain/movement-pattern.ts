import { z } from "zod";

/**
 * Movement pattern of a catalogue exercise: which joint moves and how. Ids
 * match scripts/movement-tags/taxonomy.json, which the labels were made from.
 */
export const MOVEMENT_PATTERN_IDS = [
  "horizontal-press",
  "incline-press",
  "vertical-press",
  "chest-fly",
  "rear-delt-fly",
  "lateral-raise",
  "front-raise",
  "horizontal-row",
  "vertical-pull",
  "straight-arm-pull",
  "upright-row",
  "shrug",
  "elbow-flexion",
  "elbow-extension",
  "wrist",
  "squat",
  "lunge",
  "hip-hinge",
  "hip-thrust",
  "knee-extension",
  "knee-flexion",
  "hip-abduction",
  "hip-adduction",
  "calf-raise",
  "core-flexion",
  "core-rotation",
  "core-stability",
  "carry",
  "olympic-lift",
  "plyometric",
  "cardio",
  "mobility",
  "other",
] as const;

export const movementPatternSchema = z.enum(MOVEMENT_PATTERN_IDS);
export type MovementPattern = z.infer<typeof movementPatternSchema>;

type PatternWords = {
  /** Gym words for the pattern, added to the embedded search document. */
  describe: string | null;
  /** Query phrases that mean this pattern, in {@link normalizeMovementQuery} form. */
  phrases: readonly string[];
};

const PATTERN_WORDS: Readonly<Record<MovementPattern, PatternWords>> = {
  "horizontal-press": {
    describe: "horizontal press, bench press, chest press, push-up",
    phrases: ["bench press", "chest press", "floor press", "push up", "pushup"],
  },
  "incline-press": {
    describe: "incline press, incline bench press",
    phrases: ["incline press", "incline bench", "incline bench press"],
  },
  "vertical-press": {
    describe: "overhead press, shoulder press, military press",
    phrases: [
      "overhead press",
      "shoulder press",
      "military press",
      "ohp",
      "arnold press",
      "push press",
    ],
  },
  "chest-fly": {
    describe: "chest fly, pec fly, pec deck, cable crossover",
    phrases: [
      "chest fly",
      "pec fly",
      "pec deck",
      "cable fly",
      "dumbbell fly",
      "machine fly",
      "cable crossover",
      "crossover",
      "butterfly",
    ],
  },
  "rear-delt-fly": {
    describe: "reverse fly, rear delt fly, rear delt raise",
    phrases: [
      "reverse fly",
      "rear delt fly",
      "rear fly",
      "rear delt raise",
      "rear lateral raise",
      "reverse pec deck",
      "pull apart",
    ],
  },
  "lateral-raise": {
    describe: "lateral raise, side raise",
    phrases: ["lateral raise", "side raise", "side lateral raise"],
  },
  "front-raise": {
    describe: "front raise",
    phrases: ["front raise"],
  },
  "horizontal-row": {
    describe: "row, horizontal pull",
    phrases: ["row", "seated row", "cable row", "bent over row"],
  },
  "vertical-pull": {
    describe: "vertical pull, pull-up, chin-up, lat pulldown",
    phrases: ["pull up", "pullup", "chin up", "chinup", "pulldown", "lat pulldown"],
  },
  "straight-arm-pull": {
    describe: "straight-arm pulldown, pullover",
    phrases: ["straight arm pulldown", "pullover"],
  },
  "upright-row": {
    describe: "upright row",
    phrases: ["upright row"],
  },
  shrug: {
    describe: "shrug",
    phrases: ["shrug"],
  },
  "elbow-flexion": {
    describe: "biceps curl, elbow flexion",
    phrases: ["curl", "bicep curl", "hammer curl", "preacher curl"],
  },
  "elbow-extension": {
    describe: "triceps extension, elbow extension",
    phrases: [
      "tricep extension",
      "skull crusher",
      "skullcrusher",
      "pushdown",
      "tricep pushdown",
      "tricep kickback",
      "french press",
    ],
  },
  wrist: {
    describe: "wrist curl, grip",
    phrases: ["wrist curl", "wrist roller"],
  },
  squat: {
    describe: "squat, leg press",
    phrases: ["squat", "leg press", "hack squat"],
  },
  lunge: {
    describe: "lunge, split squat, step-up",
    phrases: ["lunge", "split squat", "step up"],
  },
  "hip-hinge": {
    describe: "hip hinge, deadlift, Romanian deadlift",
    phrases: [
      "deadlift",
      "rdl",
      "romanian deadlift",
      "good morning",
      "back extension",
      "hyperextension",
    ],
  },
  "hip-thrust": {
    describe: "hip thrust, glute bridge",
    phrases: ["hip thrust", "glute bridge"],
  },
  "knee-extension": {
    describe: "leg extension, knee extension",
    phrases: ["leg extension"],
  },
  "knee-flexion": {
    describe: "leg curl, hamstring curl",
    phrases: ["leg curl", "hamstring curl", "nordic curl"],
  },
  "hip-abduction": {
    describe: "hip abduction",
    phrases: ["abduction", "abductor", "hip abduction"],
  },
  "hip-adduction": {
    describe: "hip adduction",
    phrases: ["adduction", "adductor", "hip adduction"],
  },
  "calf-raise": {
    describe: "calf raise",
    phrases: ["calf raise", "calf press", "calf"],
  },
  "core-flexion": {
    describe: "crunch, sit-up, leg raise",
    phrases: ["crunch", "sit up", "situp", "leg raise", "knee raise"],
  },
  "core-rotation": {
    describe: "core rotation, twist, woodchop",
    phrases: ["russian twist", "woodchop", "wood chop"],
  },
  "core-stability": {
    describe: "plank, core stability, ab rollout",
    phrases: ["plank", "ab rollout", "ab wheel", "pallof press"],
  },
  carry: {
    describe: "loaded carry, farmer's walk",
    phrases: ["carry", "farmer walk", "farmer's walk"],
  },
  "olympic-lift": {
    describe: "Olympic lift, clean, snatch, jerk",
    phrases: ["clean", "snatch", "jerk", "power clean", "clean and jerk"],
  },
  plyometric: {
    describe: "plyometric jump",
    phrases: ["jump", "box jump", "plyo", "plyometric"],
  },
  cardio: {
    describe: "cardio",
    phrases: [
      "cardio",
      "treadmill",
      "bike",
      "cycling",
      "elliptical",
      "rowing machine",
      "running",
      "jump rope",
    ],
  },
  mobility: {
    describe: "stretch, mobility",
    phrases: ["stretch", "mobility", "foam roll"],
  },
  other: {
    describe: null,
    phrases: [],
  },
};

/** Gym words for an exercise's pattern, or null when it has none ("other"). */
export function movementPatternDescription(
  pattern: MovementPattern,
): string | null {
  return PATTERN_WORDS[pattern].describe;
}

/** Singular form of a query word, so "flies", "rows" and "crunches" match. */
function singularWord(word: string): string {
  if (/^fl(y|ys|ye|yes|ies)$/.test(word)) {
    return "fly";
  }
  if (word === "calves") {
    return "calf";
  }
  if (word === "ups") {
    // "push-ups", "sit-ups", "pull-ups" split into "... ups".
    return "up";
  }
  if (word.length > 4 && word.endsWith("ies")) {
    return `${word.slice(0, -3)}y`;
  }
  if (word.length > 4 && /(ch|sh|x|ss)es$/.test(word)) {
    return word.slice(0, -2);
  }
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) {
    return word.slice(0, -1);
  }
  return word;
}

/** Lowercase singular words separated by single spaces; apostrophes dropped. */
export function normalizeMovementQuery(query: string): string {
  return query
    .toLowerCase()
    .replace(/['’]/gu, "")
    .split(/[^a-z0-9]+/u)
    .filter((word) => word !== "")
    .map(singularWord)
    .join(" ");
}

/** Longest first; ties keep taxonomy order (sort is stable). */
const PHRASES: readonly { phrase: string; pattern: MovementPattern }[] =
  MOVEMENT_PATTERN_IDS.flatMap((pattern) =>
    PATTERN_WORDS[pattern].phrases.map((phrase) => ({
      phrase: normalizeMovementQuery(phrase),
      pattern,
    })),
  ).sort((left, right) => right.phrase.length - left.phrase.length);

/**
 * The pattern a query asks for. A fly with "reverse" or "rear" anywhere in
 * the query is a rear-delt fly ("reverse dumbbell fly"); otherwise the longest
 * matching phrase wins ("upright row" over "row", "leg curl" over "curl").
 * Null when nothing matches.
 */
export function movementPatternOfQuery(query: string): MovementPattern | null {
  const normalized = normalizeMovementQuery(query);
  const words = new Set(normalized.split(" "));
  if (words.has("fly") && (words.has("reverse") || words.has("rear"))) {
    return "rear-delt-fly";
  }
  const padded = ` ${normalized} `;
  for (const { phrase, pattern } of PHRASES) {
    if (padded.includes(` ${phrase} `)) {
      return pattern;
    }
  }
  return null;
}
