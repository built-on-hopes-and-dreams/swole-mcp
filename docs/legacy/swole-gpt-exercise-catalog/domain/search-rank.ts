import { movementPatternOfQuery } from "./movement-pattern";
import { exerciseLexicalFields } from "./search-document";
import type { ExerciseCatalogItem } from "./types";

export const EXERCISE_SEARCH_COSINE_WEIGHT = 0.75;
export const EXERCISE_SEARCH_LEXICAL_WEIGHT = 0.25;
/** Drop rows with no lexical hit below this cosine. */
export const EXERCISE_SEARCH_COSINE_FLOOR = 0.22;
/**
 * Added when the query names a movement pattern ("reverse flies") and the
 * exercise has it, so every variant of that movement outranks exercises that
 * only share a word ("reverse crunch").
 */
export const EXERCISE_SEARCH_PATTERN_BOOST = 0.2;

export function tokenizeSearch(value: string): string[] {
  return value
    .trim()
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((token) => token.length > 0);
}

export function cosineSimilarity(
  left: ArrayLike<number>,
  right: ArrayLike<number>,
): number {
  const n = Math.min(left.length, right.length);
  let dot = 0;
  for (let i = 0; i < n; i++) {
    dot += (left[i] ?? 0) * (right[i] ?? 0);
  }
  return dot;
}

export function lexicalScore(query: string, item: ExerciseCatalogItem): number {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return 0;
  }

  const { name, aliases, rest } = exerciseLexicalFields(item);
  if (name === needle || aliases.includes(needle)) {
    return 1;
  }
  if (
    name.includes(needle) ||
    aliases.some((alias) => alias.includes(needle) || needle.includes(alias))
  ) {
    return 0.95;
  }

  const tokens = tokenizeSearch(needle);
  if (tokens.length === 0) {
    return 0;
  }

  let hits = 0;
  for (const token of tokens) {
    if (name.includes(token) || aliases.some((alias) => alias.includes(token))) {
      hits += 1;
    } else if (rest.includes(token)) {
      hits += 0.45;
    }
  }
  return Math.min(1, hits / tokens.length);
}

export function exerciseSearchScore(input: {
  cosine: number;
  lexical: number;
}): number {
  return (
    EXERCISE_SEARCH_COSINE_WEIGHT * input.cosine +
    EXERCISE_SEARCH_LEXICAL_WEIGHT * input.lexical
  );
}

/**
 * Where an exercise's vector is found. Only `get` is asked of it, so a search
 * can look in the shared catalogue's vectors and then a user's own without
 * copying either into one map.
 */
export type EmbeddingLookup = {
  get(id: string): ArrayLike<number> | undefined;
};

export function rankExercises(input: {
  query: string;
  queryEmbedding: ArrayLike<number>;
  items: readonly ExerciseCatalogItem[];
  embeddings: EmbeddingLookup;
}): ExerciseCatalogItem[] {
  const scored: { item: ExerciseCatalogItem; score: number }[] = [];
  const queryPattern = movementPatternOfQuery(input.query);

  for (const item of input.items) {
    const embedding = input.embeddings.get(item.id);
    if (embedding == null) {
      continue;
    }
    const cosine = cosineSimilarity(input.queryEmbedding, embedding);
    const lexical = lexicalScore(input.query, item);
    const samePattern = queryPattern != null && item.movementPattern === queryPattern;
    if (cosine < EXERCISE_SEARCH_COSINE_FLOOR && lexical === 0 && !samePattern) {
      continue;
    }
    scored.push({
      item,
      score:
        exerciseSearchScore({ cosine, lexical }) +
        (samePattern ? EXERCISE_SEARCH_PATTERN_BOOST : 0),
    });
  }

  scored.sort((left, right) => {
    if (left.score !== right.score) {
      return right.score - left.score;
    }
    return left.item.name.localeCompare(right.item.name);
  });
  return scored.map((entry) => entry.item);
}
