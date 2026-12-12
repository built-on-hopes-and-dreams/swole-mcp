import { leavesOfShareSlug } from "../muscles/slugs";
import type { MuscleAllocation } from "../muscles/types";
import type { WorkoutExercise } from "../workout/entities";
import type { MovementPattern } from "./movement-pattern";
import { cosineSimilarity, type EmbeddingLookup } from "./search-rank";
import type { ExerciseCatalogItem } from "./types";

/** Suggestions returned when the search box is empty. */
export const EXERCISE_SUGGESTION_LIMIT = 8;
/** Most recent sessions read for suggestions; older ones barely count after decay. */
export const EXERCISE_SUGGESTION_HISTORY_SESSIONS = 200;
/** A session this many days old counts half as much as one today. */
export const EXERCISE_SUGGESTION_HALF_LIFE_DAYS = 30;

/**
 * How much each signal counts. Every signal is normalised to 0..1 first.
 * - habit: how often and how recently the user did this exact exercise (what
 *   their gym has); never generalised, since a similar lift may need a
 *   machine they do not have
 * - next: what the user does after their current exercise, from this exact
 *   exercise and from its movement pattern (so any hinge can follow a squat
 *   when the user usually hinges after squatting)
 * - together: what the user does in sessions with today's exercises and
 *   today's movement patterns
 * - fit: meaning (embedding) and muscles close to today's session; carries
 *   users with no history
 */
export const EXERCISE_SUGGESTION_WEIGHTS = {
  habit: 0.3,
  next: 0.25,
  together: 0.15,
  fit: 0.3,
} as const;

/** Share of next/together taken from the exact exercise; the rest from its pattern. */
const EXACT_SHARE = 0.6;
/** Share of fit taken from embedding meaning; the rest from muscle overlap. */
const MEANING_SHARE = 0.5;
/** The current exercise counts this many times in today's context. */
const ANCHOR_WEIGHT = 2;
/**
 * Most a repeated movement pattern is cut. The cut shrinks as the user's own
 * history shows them following this pattern with the same pattern.
 */
const REPEAT_PENALTY = 0.4;
/** Share-weighted sets on one muscle that count as heavily loaded today. */
const HEAVY_SESSION_SETS = 10;
/** Score cut for an exercise that only hits heavily loaded muscles. */
const HEAVY_MUSCLE_PENALTY = 0.3;
/**
 * Each suggestion already picked with the same movement pattern multiplies
 * the next one's score by this, so history can favour a movement without it
 * filling every slot.
 */
const PICKED_PATTERN_DECAY = 0.7;

const DAY_MS = 86_400_000;

/** One catalogue exercise in the active workout, in workout order. */
export type SuggestionActiveExercise = {
  catalogExerciseId: string;
  completedSets: number;
  totalSets: number;
};

/** A past session reduced to the catalogue exercises done, in workout order. */
export type SuggestionHistorySession = {
  startedAt: number;
  performed: readonly string[];
};

/** The workout's catalogue exercises in order; custom lifts have no id to match. */
export function suggestionActiveExercises(
  exercises: readonly WorkoutExercise[],
): SuggestionActiveExercise[] {
  return exercises.flatMap((exercise) =>
    exercise.catalogExerciseId == null
      ? []
      : [
          {
            catalogExerciseId: exercise.catalogExerciseId,
            completedSets: exercise.sets.filter((set) => set.completed).length,
            totalSets: exercise.sets.length,
          },
        ],
  );
}

type LeafVector = Map<string, number>;

type CatalogEntry = {
  item: ExerciseCatalogItem;
  pattern: MovementPattern;
  /** Leaf muscle shares, summing to 1. */
  muscles: LeafVector;
  /** Unit-length search embedding (the embedder normalises). */
  embedding: ArrayLike<number> | null;
};

/**
 * Per-catalogue data suggestions reuse on every request. Build it once per
 * loaded catalogue with {@link buildSuggestionCatalog}.
 */
export type SuggestionCatalog = {
  entries: readonly CatalogEntry[];
  /** Only `get` is asked of it, so a catalogue can be extended without copying. */
  byId: { get(id: string): CatalogEntry | undefined };
  dimensions: number;
};

function addAllocation(
  vector: LeafVector,
  muscles: MuscleAllocation,
  weight: number,
): void {
  for (const { slug, share } of muscles) {
    const leaves = leavesOfShareSlug(slug);
    for (const leaf of leaves) {
      vector.set(leaf, (vector.get(leaf) ?? 0) + (weight * share) / leaves.length);
    }
  }
}

function catalogEntry(
  item: ExerciseCatalogItem,
  embeddings: EmbeddingLookup,
): CatalogEntry {
  const muscles: LeafVector = new Map();
  addAllocation(muscles, item.muscles, 1);
  return {
    item,
    pattern: item.movementPattern,
    muscles,
    embedding: embeddings.get(item.id) ?? null,
  };
}

export function buildSuggestionCatalog(
  items: readonly ExerciseCatalogItem[],
  embeddings: EmbeddingLookup,
): SuggestionCatalog {
  return extendSuggestionCatalog({ entries: [], byId: new Map(), dimensions: 0 }, items, embeddings);
}

/**
 * `base` plus more exercises (one user's own), without touching `base`: the
 * shared catalogue's data is built once and reused, and what a user added is
 * layered on for their request only.
 */
export function extendSuggestionCatalog(
  base: SuggestionCatalog,
  items: readonly ExerciseCatalogItem[],
  embeddings: EmbeddingLookup,
): SuggestionCatalog {
  if (items.length === 0) {
    return base;
  }
  const added = items.map((item) => catalogEntry(item, embeddings));
  const addedById = new Map(added.map((entry) => [entry.item.id, entry] as const));
  let dimensions = base.dimensions;
  for (const entry of added) {
    if (entry.embedding != null) {
      dimensions = Math.max(dimensions, entry.embedding.length);
    }
  }
  return {
    entries: [...base.entries, ...added],
    byId: { get: (id) => addedById.get(id) ?? base.byId.get(id) },
    dimensions,
  };
}

function leafCosine(left: LeafVector, right: LeafVector): number {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (const [leaf, value] of left) {
    dot += value * (right.get(leaf) ?? 0);
    leftNorm += value * value;
  }
  for (const value of right.values()) {
    rightNorm += value * value;
  }
  return leftNorm === 0 || rightNorm === 0
    ? 0
    : dot / Math.sqrt(leftNorm * rightNorm);
}

/** Share of the exercise's muscles that are already heavily loaded today (0..1). */
function heavyShare(candidate: LeafVector, sessionLoad: LeafVector): number {
  let heavy = 0;
  for (const [leaf, share] of candidate) {
    heavy += share * Math.min(1, (sessionLoad.get(leaf) ?? 0) / HEAVY_SESSION_SETS);
  }
  return heavy;
}

function add<K>(map: Map<K, number>, key: K, value: number): void {
  map.set(key, (map.get(key) ?? 0) + value);
}

/**
 * Scales a signal so its strongest key that can still be suggested scores 1.
 * Keys outside `inScope` (filtered out, already in the workout, no longer in
 * the catalogue) would otherwise set the scale and shrink every candidate.
 */
function normaliser<K>(
  map: ReadonlyMap<K, number>,
  inScope: (key: K) => boolean,
): (key: K) => number {
  let max = 0;
  for (const [key, value] of map) {
    if (inScope(key)) {
      max = Math.max(max, value);
    }
  }
  return (key) => (max === 0 ? 0 : (map.get(key) ?? 0) / max);
}

/**
 * The exercise the user is on: the last one with a completed set, or the last
 * one in the workout when nothing is completed yet.
 */
function anchorOf(
  active: readonly SuggestionActiveExercise[],
): string | null {
  for (let i = active.length - 1; i >= 0; i--) {
    const entry = active[i];
    if (entry != null && entry.completedSets > 0) {
      return entry.catalogExerciseId;
    }
  }
  return active.at(-1)?.catalogExerciseId ?? null;
}

/** "other" says nothing about the movement, so it never links exercises. */
function meaningfulPattern(
  pattern: MovementPattern | undefined,
): MovementPattern | null {
  return pattern == null || pattern === "other" ? null : pattern;
}

/**
 * Up to `limit` catalogue exercises to add next, best first, among those
 * `include` accepts. Exercises already in the workout are left out. With no
 * history and no active workout nothing scores, so the result is empty.
 */
export function suggestNextExercises(input: {
  catalog: SuggestionCatalog;
  active: readonly SuggestionActiveExercise[];
  history: readonly SuggestionHistorySession[];
  now: number;
  include: (item: ExerciseCatalogItem) => boolean;
  limit: number;
}): ExerciseCatalogItem[] {
  const { catalog } = input;
  const patternOf = (id: string) =>
    meaningfulPattern(catalog.byId.get(id)?.pattern);
  const activeIds = new Set(input.active.map((entry) => entry.catalogExerciseId));
  const candidates = catalog.entries.filter(
    (entry) => !activeIds.has(entry.item.id) && input.include(entry.item),
  );
  const candidateIds = new Set(candidates.map((entry) => entry.item.id));
  const candidatePatterns = new Set(
    candidates.flatMap((entry) => meaningfulPattern(entry.pattern) ?? []),
  );
  const isCandidate = (id: string) => candidateIds.has(id);
  const isCandidatePattern = (pattern: MovementPattern) =>
    candidatePatterns.has(pattern);
  const anchor = anchorOf(input.active);
  const anchorPattern = anchor == null ? null : patternOf(anchor);
  const activePatterns = new Set(
    input.active.flatMap((entry) => patternOf(entry.catalogExerciseId) ?? []),
  );

  const habit = new Map<string, number>();
  const nextExact = new Map<string, number>();
  const nextPattern = new Map<MovementPattern, number>();
  const togetherExact = new Map<string, number>();
  const togetherPattern = new Map<MovementPattern, number>();

  for (const session of input.history) {
    const ageDays = Math.max(0, input.now - session.startedAt) / DAY_MS;
    const decay = 0.5 ** (ageDays / EXERCISE_SUGGESTION_HALF_LIFE_DAYS);
    const performed = new Set(session.performed);
    const patterns = new Set(
      session.performed.flatMap((id) => patternOf(id) ?? []),
    );

    // Today's exercises are never suggested, so they stay out of the maps a
    // signal is scaled against.
    for (const id of performed) {
      if (!activeIds.has(id)) {
        add(habit, id, decay);
      }
    }

    if (activeIds.size > 0) {
      let overlap = 0;
      for (const id of activeIds) {
        if (performed.has(id)) {
          overlap += 1;
        }
      }
      if (overlap > 0) {
        for (const id of performed) {
          if (!activeIds.has(id)) {
            add(togetherExact, id, (decay * overlap) / activeIds.size);
          }
        }
      }
    }

    if (activePatterns.size > 0) {
      let overlap = 0;
      for (const pattern of activePatterns) {
        if (patterns.has(pattern)) {
          overlap += 1;
        }
      }
      if (overlap > 0) {
        for (const pattern of patterns) {
          add(togetherPattern, pattern, (decay * overlap) / activePatterns.size);
        }
      }
    }

    if (anchor != null) {
      const at = session.performed.indexOf(anchor);
      if (at !== -1) {
        const following = session.performed
          .slice(at + 1)
          .find((id) => !activeIds.has(id));
        if (following != null) {
          add(nextExact, following, decay);
        }
      }
    }

    // What follows the anchor's movement pattern, once per session. Includes
    // the same pattern, which is how a user's habit of repeating shows up.
    if (anchorPattern != null) {
      const at = session.performed.findIndex(
        (id) => patternOf(id) === anchorPattern,
      );
      if (at !== -1) {
        const followingPattern = session.performed
          .slice(at + 1)
          .map(patternOf)
          .find((pattern) => pattern != null);
        if (followingPattern != null) {
          add(nextPattern, followingPattern, decay);
        }
      }
    }
  }

  // Today's context: the meaning of the session (anchor counted double), its
  // muscle load, and how much of it each movement pattern already covers.
  const context = new Float64Array(catalog.dimensions);
  let contextWeight = 0;
  const sessionLoad: LeafVector = new Map();
  const patternWeight = new Map<MovementPattern, number>();
  for (const entry of input.active) {
    const known = catalog.byId.get(entry.catalogExerciseId);
    if (known == null) {
      continue;
    }
    const weight = entry.catalogExerciseId === anchor ? ANCHOR_WEIGHT : 1;
    contextWeight += weight;
    addAllocation(sessionLoad, known.item.muscles, entry.totalSets);
    const pattern = meaningfulPattern(known.pattern);
    if (pattern != null) {
      add(patternWeight, pattern, weight);
    }
    if (known.embedding != null) {
      for (let d = 0; d < context.length; d++) {
        context[d] = (context[d] ?? 0) + weight * (known.embedding[d] ?? 0);
      }
    }
  }
  let contextNorm = 0;
  for (const value of context) {
    contextNorm += value * value;
  }
  contextNorm = Math.sqrt(contextNorm);

  // Meaning is min-max scaled over the candidates: raw MiniLM cosines sit in
  // a narrow band, so unscaled they would barely separate candidates.
  const meaning = new Map<string, number>();
  if (contextNorm > 0) {
    let min = Infinity;
    let max = -Infinity;
    for (const entry of candidates) {
      if (entry.embedding == null) {
        continue;
      }
      const cosine = cosineSimilarity(entry.embedding, context) / contextNorm;
      meaning.set(entry.item.id, cosine);
      min = Math.min(min, cosine);
      max = Math.max(max, cosine);
    }
    for (const [id, cosine] of meaning) {
      meaning.set(id, max > min ? (cosine - min) / (max - min) : 0);
    }
  }

  const habitScore = normaliser(habit, isCandidate);
  const nextExactScore = normaliser(nextExact, isCandidate);
  const nextPatternScore = normaliser(nextPattern, isCandidatePattern);
  const togetherExactScore = normaliser(togetherExact, isCandidate);
  const togetherPatternScore = normaliser(togetherPattern, isCandidatePattern);

  const scored: {
    item: ExerciseCatalogItem;
    pattern: MovementPattern | null;
    score: number;
  }[] = [];
  for (const entry of candidates) {
    const { item } = entry;
    const pattern = meaningfulPattern(entry.pattern);
    const next =
      EXACT_SHARE * nextExactScore(item.id) +
      (1 - EXACT_SHARE) * (pattern == null ? 0 : nextPatternScore(pattern));
    const together =
      EXACT_SHARE * togetherExactScore(item.id) +
      (1 - EXACT_SHARE) *
        (pattern == null ? 0 : togetherPatternScore(pattern));
    const fit =
      contextWeight === 0
        ? 0
        : MEANING_SHARE * (meaning.get(item.id) ?? 0) +
          (1 - MEANING_SHARE) * leafCosine(entry.muscles, sessionLoad);
    const base =
      EXERCISE_SUGGESTION_WEIGHTS.habit * habitScore(item.id) +
      EXERCISE_SUGGESTION_WEIGHTS.next * next +
      EXERCISE_SUGGESTION_WEIGHTS.together * together +
      EXERCISE_SUGGESTION_WEIGHTS.fit * fit;
    if (base <= 0) {
      continue;
    }
    // A movement already in the session is cut, less so when the user's
    // history shows them following the current pattern with this one.
    const repeated =
      pattern == null || contextWeight === 0
        ? 0
        : (patternWeight.get(pattern) ?? 0) / contextWeight;
    const repeatCut =
      REPEAT_PENALTY *
      repeated *
      (1 - (pattern == null ? 0 : nextPatternScore(pattern)));
    scored.push({
      item,
      pattern,
      score:
        base *
        (1 - repeatCut) *
        (1 - HEAVY_MUSCLE_PENALTY * heavyShare(entry.muscles, sessionLoad)),
    });
  }

  // Greedy pick: each slot takes the best score after the same-pattern decay
  // from earlier picks. limit x candidates, so a few thousand comparisons.
  const picked: ExerciseCatalogItem[] = [];
  const pickedPatterns = new Map<MovementPattern, number>();
  const remaining = new Set(scored);
  while (picked.length < input.limit && remaining.size > 0) {
    let best: (typeof scored)[number] | null = null;
    let bestScore = -Infinity;
    for (const candidate of remaining) {
      const repeats =
        candidate.pattern == null ? 0 : (pickedPatterns.get(candidate.pattern) ?? 0);
      const score = candidate.score * PICKED_PATTERN_DECAY ** repeats;
      if (
        score > bestScore ||
        (score === bestScore &&
          best != null &&
          candidate.item.name.localeCompare(best.item.name) < 0)
      ) {
        best = candidate;
        bestScore = score;
      }
    }
    if (best == null) {
      break;
    }
    remaining.delete(best);
    picked.push(best.item);
    if (best.pattern != null) {
      add(pickedPatterns, best.pattern, 1);
    }
  }
  return picked;
}
