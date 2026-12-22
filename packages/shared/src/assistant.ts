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
import { HOUSEHOLD_MEASURES } from './diet/vocab.ts';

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

/**
 * The fields of a streamed answer that are already whole ("fields filling in as they come"): each
 * top-level property whose value has closed, checked on its own against its field schema. Fields
 * still being written, and any that fail their check, are left out. The answer is generated under
 * the JSON schema, so the text so far is always the start of one JSON object.
 */
export function readPartialAnswer<S extends z.ZodRawShape>(schema: z.ZodObject<S>, partial: string): Partial<z.infer<z.ZodObject<S>>> {
  // The end of the last top-level property whose value is complete.
  let depth = 0;
  let inString = false;
  let escaped = false;
  let lastWhole = -1;
  let closed = -1;
  for (let i = 0; i < partial.length; i++) {
    const ch = partial[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) {
        closed = i;
        break;
      }
    } else if (ch === ',' && depth === 1) lastWhole = i;
  }
  const text = closed >= 0 ? partial.slice(0, closed + 1) : lastWhole >= 0 ? `${partial.slice(0, lastWhole)}}` : '';
  if (!text) return {};
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return {};
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return {};
  // Like the full check (`.strict()`): a key outside the schema means the answer is off, so nothing counts.
  if (Object.keys(json).some((k) => !Object.hasOwn(schema.shape, k))) return {};
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema.shape) as [string, z.ZodType][]) {
    if (!(key in json)) continue;
    const r = field.safeParse((json as Record<string, unknown>)[key]);
    if (r.success) out[key] = r.data;
  }
  return out as Partial<z.infer<z.ZodObject<S>>>;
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

// ── Describe it in words (lifestyle D-5, 2.5 layer 3) ────────────────────────

/** Units a described item may name: grams, millilitres, a count of pieces, or a household measure. */
export const DESCRIBE_UNITS = ['g', 'ml', 'piece', ...HOUSEHOLD_MEASURES.map((m) => m.id)] as const;
export type DescribeUnit = (typeof DESCRIBE_UNITS)[number];

/**
 * Describe job: the foods a sentence names, each as the words to search the catalogue for and how
 * much. The model never gives nutrient values (2.5: "The model never invents nutrient values"); each
 * item is searched on the phone and shown as a draft entry for the user to confirm.
 */
export const foodDescriptionAnswerSchema = z
  .object({
    items: z
      .array(z.object({ query: z.string().min(1).max(60), amount: z.number().gt(0).max(5000), unit: z.enum(DESCRIBE_UNITS as unknown as [DescribeUnit, ...DescribeUnit[]]) }).strict())
      .max(12),
  })
  .strict();
export type FoodDescriptionAnswer = z.infer<typeof foodDescriptionAnswerSchema>;
export const foodDescriptionJsonSchema = z.toJSONSchema(foodDescriptionAnswerSchema, { target: 'draft-2020-12' });

/** The Describe job's messages: English, Hindi words in Latin letters (Hinglish) and mixes of both. */
export function foodDescriptionMessages(text: string): ChatMessage[] {
  return [
    {
      role: 'system',
      content:
        'You split a description of what someone ate into foods. For each food give "query" (the food\'s usual name, singular, in English or its common Indian name, without amounts), "amount" and "unit". ' +
        `Units: g, ml, piece, or one of ${list(HOUSEHOLD_MEASURES)}. Hindi number words count: ek 1, do 2, teen 3, char 4, aadha 0.5. ` +
        'When no amount is said, use 1 of the food\'s usual measure. Never give calories or nutrients. Answer with JSON only.',
    },
    { role: 'user', content: text },
  ];
}

/**
 * The least total memory a phone needs for the assistant to be offered (D-5: "on phones below its
 * memory floor Describe is not offered, the screen says why").
 *
 * UNMEASURED. ADR 0027 sets the floor after measuring the model on a mid-tier phone, and that
 * measurement has not been made: 3 GiB is a placeholder, the line Android itself draws for low-RAM
 * devices (Android Go is for 2 GB and under) plus room for the 0.4 GB model and its runtime. Replace
 * it with the measured floor (ADR 0027; recorded as unmeasured in ADR 0055).
 */
export const ASSISTANT_MIN_MEMORY_BYTES = 3 * 1024 ** 3;
