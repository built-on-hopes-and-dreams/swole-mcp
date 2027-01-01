import {
  customExerciseAnswerSchema,
  customExerciseJsonSchema,
  customExerciseMessages,
  readAnswer,
  readPartialAnswer,
  type ChatMessage,
  type CustomExerciseAnswer,
  type MuscleAllocation,
} from '@swole/shared';
import type { LibraryExercise } from './library';
import type { Embedder, MeaningIndex } from './meaning';

/**
 * The on-device assistant's work on exercises (ADR 0027): filling in a new one from its name. What it says is checked against
 * the schema and only ever offered. It has no part in search (ADR 0118): it knows too few gym words.
 */

/** The on-device language model, whatever runs it. Answers one prompt under a JSON schema. */
export interface Assistant {
  readonly model: string;
  /** `onText` gets the answer so far as it is written (token by token), when the runner streams. */
  generate: (messages: ChatMessage[], jsonSchema: object, signal?: AbortSignal, onText?: (soFar: string) => void) => Promise<string>;
}

/** Typing pause before the assistant is asked (design: ~600 ms). */
export const ASSISTANT_IDLE_MS = 600;

export interface CustomExerciseSuggestion extends CustomExerciseAnswer {
  /** Muscle shares copied from the nearest catalogue exercise of the same pattern and equipment. */
  muscles: { from: LibraryExercise; shares: MuscleAllocation } | null;
}

/**
 * The catalogue exercise closest in meaning to `nameVector` among those with the same movement
 * pattern that use all of `equipment`. Undefined when none qualifies or none has a vector.
 */
export function nearestSameKind(
  items: readonly LibraryExercise[],
  index: MeaningIndex,
  nameVector: ArrayLike<number>,
  pattern: LibraryExercise['movementPattern'],
  equipment: readonly LibraryExercise['equipment'][number][],
): LibraryExercise | undefined {
  const scores = index.scores(nameVector);
  let best: { ex: LibraryExercise; cos: number } | undefined;
  for (const e of items) {
    if (e.custom || e.deleted || e.movementPattern !== pattern || e.muscles.length === 0) continue;
    if (!equipment.every((q) => e.equipment.includes(q))) continue;
    const cos = scores.get(e.id);
    if (cos !== undefined && (!best || cos > best.cos)) best = { ex: e, cos };
  }
  return best?.ex;
}

/**
 * The form job: what a new exercise is, from its name. The model gives equipment, categories,
 * pattern and what to log; muscles come from the nearest catalogue exercise, never from the model.
 * Null when the answer fails its check.
 */
export async function askCustomExercise(
  assistant: Assistant,
  name: string,
  ctx: { items: readonly LibraryExercise[]; index: MeaningIndex; embedder: Embedder | null },
  signal?: AbortSignal,
  /** Each time another field is whole and valid: the fields so far (design: "fields filling in as they come"). */
  onFields?: (fields: Partial<CustomExerciseAnswer>) => void,
): Promise<CustomExerciseSuggestion | null> {
  let shown = 0;
  const raw = await assistant.generate(customExerciseMessages(name), customExerciseJsonSchema, signal, (soFar) => {
    if (!onFields || signal?.aborted) return;
    const fields = readPartialAnswer(customExerciseAnswerSchema, soFar);
    const n = Object.keys(fields).length;
    if (n > shown) {
      shown = n;
      onFields(fields);
    }
  });
  const answer = readAnswer(customExerciseAnswerSchema, raw);
  if (!answer) return null;
  let muscles: CustomExerciseSuggestion['muscles'] = null;
  if (ctx.embedder && answer.movementPattern !== 'other') {
    const v = await ctx.embedder.embed(name);
    const near = nearestSameKind(ctx.items, ctx.index, v, answer.movementPattern, answer.equipment);
    if (near) muscles = { from: near, shares: near.muscles };
  }
  return { ...answer, muscles };
}
