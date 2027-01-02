import { z } from 'zod';
import { categoryLabel, equipmentLabel, movementPatternLabel, type Exercise } from './exercises.ts';
import { muscleSlugLabel } from './muscles/index.ts';

// Both runtimes have these (Node 16+, Hermes); the shared lib is plain ES2022.
declare function btoa(data: string): string;
declare function atob(data: string): string;

/**
 * Closeness in meaning (ADR 0027; search itself needs none, ADR 0118). The server embeds every catalogue exercise with the same
 * MiniLM file the phone uses, and ships the vectors with the catalogue; the phone embeds the query
 * and its own exercises. Both sides build the text to embed with `exerciseSearchText`, so a change
 * here makes the shipped vectors stale (their `textHash` no longer matches) and the catalogue check fails.
 */

/** The model both sides use. Changing it means new vectors for the whole catalogue. */
export const EMBEDDING_MODEL = {
  id: 'all-minilm-l6-v2-xnnpack-int8',
  modelUrl:
    'https://huggingface.co/software-mansion/all-MiniLM-L6-v2-ExecuTorch/resolve/v1.0.0/xnnpack/all_minilm_l6_v2_xnnpack_int8.pte',
  tokenizerUrl: 'https://huggingface.co/software-mansion/all-MiniLM-L6-v2-ExecuTorch/resolve/v1.0.0/tokenizer.json',
  dims: 384,
} as const;

/** MiniLM was trained near 128–256 tokens; keep the text in that range (as in swole-gpt). */
export const SEARCH_TEXT_MAX_CHARS = 1200;

/** Name first, then what it is: "Name. aliases. Movement: x. Muscles: a, b. Equipment: c. Category: d. how-to". */
export function exerciseSearchText(ex: Pick<Exercise, 'name' | 'aliases' | 'movementPattern' | 'muscles' | 'equipment' | 'categories' | 'description'>): string {
  const aliases = ex.aliases.map((a) => a.trim()).filter(Boolean);
  const muscles = [...ex.muscles].sort((a, b) => b.share - a.share).map((m) => muscleSlugLabel(m.slug));
  const parts = [
    ex.name.trim(),
    aliases.join(', '),
    ex.movementPattern === 'other' ? '' : `Movement: ${movementPatternLabel(ex.movementPattern)}`,
    muscles.length ? `Muscles: ${muscles.join(', ')}` : '',
    ex.equipment.length ? `Equipment: ${ex.equipment.map(equipmentLabel).join(', ')}` : '',
    ex.categories.length ? `Category: ${ex.categories.map(categoryLabel).join(', ')}` : '',
    ex.description.trim(),
  ].filter((p) => p !== '');
  return parts.join('. ').slice(0, SEARCH_TEXT_MAX_CHARS);
}

/** A food's text to embed (lifestyle 2.5 layer 2): its name, then the names people search it by. */
export function foodSearchText(f: { name: string; aliases: readonly string[] }): string {
  const aliases = [...new Set(f.aliases.map((a) => a.trim()).filter(Boolean))];
  return [f.name.trim(), aliases.join(', ')].filter((p) => p !== '').join('. ').slice(0, SEARCH_TEXT_MAX_CHARS);
}

/** FNV-1a over UTF-16 code units: the same on the server and the phone, no platform crypto. */
export function textHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * Texts both sides embed to prove they agree: the server ships its vectors for these, the phone
 * embeds them once after the model loads and compares. Gym phrasing, short and long.
 */
export const AGREEMENT_PROBES = [
  'db chest',
  'seated chest fly',
  'romanian deadlift',
  'reverse flies',
  'something for my hamstrings without a barbell',
  'Pull-up. chin up. Movement: Vertical pull. Muscles: Latissimus dorsi, Biceps brachii. Equipment: Pull-up bar. Category: Strength',
] as const;

/** Lowest cosine between the phone's and the server's vector for a probe that still counts as agreeing. */
export const AGREEMENT_MIN_COSINE = 0.98;

/** One vector, quantised to int8 with its own scale (value = byte × scale): 384 B a row, ~330 KB a catalogue. */
export const packedVectorSchema = z.object({
  scale: z.number().positive(),
  /** base64 of `dims` signed bytes. */
  data: z.string().min(1),
});
export type PackedVector = z.infer<typeof packedVectorSchema>;

/**
 * A catalogue row's vector as the server stores it (`exercises.search_vector`) and sends it with
 * GET /exercises?since=: the phone keeps it only when the model and the text it was made from match.
 */
export const catalogVectorSchema = packedVectorSchema.extend({
  model: z.string().min(1),
  textHash: z.string().length(8),
});
export type CatalogVector = z.infer<typeof catalogVectorSchema>;

export const vectorPackSchema = z.object({
  model: z.string().min(1),
  dims: z.number().int().positive(),
  /** Catalogue version the rows were made for. */
  version: z.number().int().nonnegative(),
  rows: z.record(z.string(), packedVectorSchema.extend({ textHash: z.string().length(8) })),
  probes: z.array(z.object({ text: z.string(), vector: packedVectorSchema })),
});
export type VectorPack = z.infer<typeof vectorPackSchema>;

export function packVector(v: ArrayLike<number>): PackedVector {
  let max = 0;
  for (let i = 0; i < v.length; i++) max = Math.max(max, Math.abs(v[i]!));
  const scale = max > 0 ? max / 127 : 1;
  let bin = '';
  for (let i = 0; i < v.length; i++) {
    const q = Math.max(-127, Math.min(127, Math.round(v[i]! / scale)));
    bin += String.fromCharCode(q & 0xff);
  }
  return { scale, data: btoa(bin) };
}

export function unpackVector(p: PackedVector, dims: number): Float32Array {
  const bin = atob(p.data);
  if (bin.length !== dims) throw new Error(`vector has ${bin.length} values, expected ${dims}`);
  const out = new Float32Array(dims);
  for (let i = 0; i < dims; i++) {
    const b = bin.charCodeAt(i);
    out[i] = (b > 127 ? b - 256 : b) * p.scale;
  }
  return out;
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
}

/** Catalogue rows with no vector, or whose text changed since the vector was made. */
export function staleVectorRows(pack: VectorPack, exercises: readonly Exercise[]): string[] {
  return exercises.filter((e) => pack.rows[e.id]?.textHash !== textHash(exerciseSearchText(e))).map((e) => e.id);
}

/** The probes whose phone vector differs from the server's: empty means the two sides agree. */
export function disagreeingProbes(pack: VectorPack, onPhone: (text: string) => ArrayLike<number>): string[] {
  return pack.probes.filter((p) => cosine(unpackVector(p.vector, pack.dims), onPhone(p.text)) < AGREEMENT_MIN_COSINE).map((p) => p.text);
}
