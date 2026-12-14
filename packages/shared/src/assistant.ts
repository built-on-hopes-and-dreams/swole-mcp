import { z } from 'zod';
import {
  CATEGORIES,
  CUSTOM_METRICS,
  EQUIPMENT,
  MOVEMENT_PATTERNS,
  categoryIdSchema,
  equipmentIdSchema,
  movementPatternSchema,
  type CustomMetricId,
} from './exercises.ts';
import { MUSCLE_TOP_LEVEL_GROUP_IDS, type MuscleGroupId } from './muscles/index.ts';

/**
 * The on-device assistant, layer 3 of search (ADR 0027): Hammer 2.1 0.5B answers two small jobs
 * under a JSON schema (constrained decoding), and every answer is checked again here with zod. A
 * failed check is ignored; a passing one is only ever shown as suggestions the user can undo.
 * The schemas use plain keywords only (no anyOf/oneOf), which is what the constraint compiler takes.
 */

export const ASSISTANT_MODEL = {
  id: 'hammer-2.1-0.5b-xnnpack-8da4w',
  modelUrl: 'https://huggingface.co/software-mansion/Hammer2.1-ExecuTorch/resolve/v1.0.0/0_5b/xnnpack/hammer_2_1_0_5b_xnnpack_8da4w.pte',
  tokenizerUrl: 'https://huggingface.co/software-mansion/Hammer2.1-ExecuTorch/resolve/v1.0.0/tokenizer.json',
  tokenizerConfigUrl: 'https://huggingface.co/software-mansion/Hammer2.1-ExecuTorch/resolve/v1.0.0/tokenizer_config.json',
} as const;

const topGroupSchema = z.enum(MUSCLE_TOP_LEVEL_GROUP_IDS as unknown as [MuscleGroupId, ...MuscleGroupId[]]);
const customMetricSchema = z.enum(CUSTOM_METRICS as unknown as [CustomMetricId, ...CustomMetricId[]]);
const choicePatterns = movementPatternSchema.exclude(['other']);

/** Search job: the filter a sentence asks for, from fixed lists only. */
export const searchFilterAnswerSchema = z
  .object({
    muscles: z.array(topGroupSchema).max(4),
    equipment: z.array(equipmentIdSchema).max(4),
    patterns: z.array(choicePatterns).max(4),
    avoid: z
      .object({
        muscles: z.array(topGroupSchema).max(4),
        equipment: z.array(equipmentIdSchema).max(4),
        patterns: z.array(choicePatterns).max(4),
      })
      .strict(),
  })
  .strict();
export type SearchFilterAnswer = z.infer<typeof searchFilterAnswerSchema>;

/** Form job: what a new exercise is, from its name. Muscles are never asked of the model. */
export const customExerciseAnswerSchema = z
  .object({
    equipment: z.array(equipmentIdSchema).max(4),
    categories: z.array(categoryIdSchema).max(3),
    movementPattern: movementPatternSchema,
    metrics: z.array(customMetricSchema).min(1).max(4),
  })
  .strict();
export type CustomExerciseAnswer = z.infer<typeof customExerciseAnswerSchema>;

export const searchFilterJsonSchema = z.toJSONSchema(searchFilterAnswerSchema, { target: 'draft-2020-12' });
export const customExerciseJsonSchema = z.toJSONSchema(customExerciseAnswerSchema, { target: 'draft-2020-12' });

/** Checks a model answer: the parsed value, or null for anything that isn't valid JSON for the schema. */
export function readAnswer<T>(schema: z.ZodType<T>, raw: string): T | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const out = schema.safeParse(json);
  return out.success ? out.data : null;
}

export interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

const list = (items: readonly { id: string; label: string }[]) => items.map((i) => `${i.id} (${i.label})`).join(', ');

/** The search job's messages. The lists are also in the schema; naming them helps a small model pick. */
export function searchFilterMessages(query: string): ChatMessage[] {
  return [
    {
      role: 'system',
      content:
        'You turn a gym exercise search into filters. Use only what the words ask for; leave a list empty when the words say nothing about it. ' +
        'Put what the user wants to leave out under "avoid". ' +
        `Muscle groups: ${MUSCLE_TOP_LEVEL_GROUP_IDS.join(', ')}. Equipment: ${list(EQUIPMENT)}. ` +
        `Movement patterns: ${list(MOVEMENT_PATTERNS.filter((p) => p.id !== 'other'))}. Answer with JSON only.`,
    },
    { role: 'user', content: query },
  ];
}

/** The form job's messages. */
export function customExerciseMessages(name: string): ChatMessage[] {
  return [
    {
      role: 'system',
      content:
        'You fill in a new gym exercise from its name: the equipment it uses, its categories, its movement pattern and what each set logs. ' +
        `Equipment: ${list(EQUIPMENT)}. Categories: ${list(CATEGORIES)}. Movement patterns: ${list(MOVEMENT_PATTERNS)}. ` +
        `Set logs: ${CUSTOM_METRICS.join(', ')}. Answer with JSON only.`,
    },
    { role: 'user', content: name },
  ];
}
