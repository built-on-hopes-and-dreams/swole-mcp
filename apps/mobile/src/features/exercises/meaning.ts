import {
  AGREEMENT_MIN_COSINE,
  EMBEDDING_MODEL,
  cosine,
  exerciseSearchText,
  packVector,
  packedVectorSchema,
  textHash,
  unpackVector,
  type VectorPack,
} from '@swole/shared';
import type { LocalDb } from '../../data/local';
import type { LibraryExercise } from './library';

/**
 * Meaning search, layer 2 (ADR 0027). Catalogue vectors come from the server, made with the same
 * MiniLM file (`catalog-vectors.json`, bundled with the snapshot); the phone embeds the query and
 * the user's own exercises (`exercise_vectors`). Everything here is plain code over vectors, so it
 * is tested without the model; the model itself sits behind `Embedder`.
 */

/** The on-device model, whatever runs it. */
export interface Embedder {
  /** Which model file: vectors from another model are never mixed in. */
  readonly model: string;
  embed: (text: string) => Promise<Float32Array>;
}

/**
 * One model call at a time. The native model runs one forward pass at once, and the query box and
 * the background embedding of own exercises both call it; this queues their calls in order. A failed
 * call fails only its caller.
 */
export function serialEmbedder(inner: Embedder): Embedder & { close: () => Promise<void> } {
  let tail: Promise<unknown> = Promise.resolve();
  let closed = false;
  return {
    model: inner.model,
    embed: (text) => {
      const next = tail.then(() => {
        if (closed) throw new Error('The meaning model was removed');
        return inner.embed(text);
      });
      tail = next.catch(() => undefined);
      return next;
    },
    /** Refuses new calls and resolves once the call under way has finished, so the model can be freed. */
    close: () => {
      closed = true;
      return tail.then(() => undefined);
    },
  };
}

export interface MeaningIndex {
  /** How many exercises have a vector. */
  readonly size: number;
  /** Cosine of the query against every exercise that has a vector. */
  scores: (query: ArrayLike<number>) => Map<string, number>;
}

export interface MeaningStore {
  readonly model: string;
  /** Vectors for these exercises: the shipped one when its text still matches, else one made here. */
  index: (items: readonly LibraryExercise[]) => MeaningIndex;
  /** Own exercises with no vector for their current text: the phone embeds these itself. */
  toEmbed: (items: readonly LibraryExercise[]) => LibraryExercise[];
  save: (exercise: LibraryExercise, vector: ArrayLike<number>) => void;
}

const unit = (v: Float32Array): Float32Array => {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i]! * v[i]!;
  n = Math.sqrt(n);
  if (n > 0) for (let i = 0; i < v.length; i++) v[i]! /= n;
  return v;
};

export function createMeaningStore(db: LocalDb, pack: VectorPack | null, model: string = EMBEDDING_MODEL.id): MeaningStore {
  // A pack made with another model (or none bundled yet) gives no catalogue vectors.
  const shipped = pack && pack.model === model && pack.dims === EMBEDDING_MODEL.dims ? pack : null;
  const decoded = new Map<string, { hash: string; v: Float32Array }>();
  const fromPack = (id: string) => {
    const row = shipped?.rows[id];
    if (!row) return undefined;
    let d = decoded.get(id);
    if (!d) decoded.set(id, (d = { hash: row.textHash, v: unit(unpackVector(row, shipped!.dims)) }));
    return d;
  };

  let local: { key: string; rows: Map<string, { hash: string; v: Float32Array }> } | null = null;
  const localRows = () => {
    const key = db.version(['exercise_vectors']);
    if (local?.key === key) return local.rows;
    const rows = new Map<string, { hash: string; v: Float32Array }>();
    for (const r of db.sql.getAllSync<{ exercise_id: string; text_hash: string; vector: string }>(
      'SELECT exercise_id, text_hash, vector FROM exercise_vectors WHERE model = ?',
      model,
    )) {
      const p = packedVectorSchema.safeParse(JSON.parse(r.vector));
      if (p.success) rows.set(r.exercise_id, { hash: r.text_hash, v: unit(unpackVector(p.data, EMBEDDING_MODEL.dims)) });
    }
    local = { key, rows };
    return rows;
  };

  const vectorOf = (e: LibraryExercise): Float32Array | undefined => {
    const hash = textHash(exerciseSearchText(e));
    const own = localRows().get(e.id);
    if (own?.hash === hash) return own.v;
    const s = fromPack(e.id);
    return s?.hash === hash ? s.v : undefined;
  };

  let cached: { items: readonly LibraryExercise[]; key: string; index: MeaningIndex } | null = null;
  return {
    model,
    index: (items) => {
      const key = db.version(['exercise_vectors']);
      if (cached?.items === items && cached.key === key) return cached.index;
      const ids: string[] = [];
      const vecs: Float32Array[] = [];
      for (const e of items) {
        const v = vectorOf(e);
        if (v) {
          ids.push(e.id);
          vecs.push(v);
        }
      }
      const index: MeaningIndex = {
        size: ids.length,
        scores: (query) => {
          const q = unit(Float32Array.from(query as ArrayLike<number>));
          const out = new Map<string, number>();
          for (let i = 0; i < ids.length; i++) {
            const v = vecs[i]!;
            let dot = 0;
            for (let j = 0; j < v.length; j++) dot += v[j]! * q[j]!;
            out.set(ids[i]!, dot);
          }
          return out;
        },
      };
      cached = { items, key, index };
      return index;
    },
    toEmbed: (items) => items.filter((e) => e.custom && !e.deleted && !vectorOf(e)),
    save: (exercise, vector) => {
      const text = exerciseSearchText(exercise);
      db.write(() => {
        db.sql.runSync(
          `INSERT INTO exercise_vectors (exercise_id, model, text_hash, vector) VALUES (?, ?, ?, ?)
           ON CONFLICT (exercise_id) DO UPDATE SET model = excluded.model, text_hash = excluded.text_hash, vector = excluded.vector`,
          exercise.id,
          model,
          textHash(text),
          JSON.stringify(packVector(vector)),
        );
        db.changed('exercise_vectors');
      });
    },
  };
}

/** The probes whose vector on this phone differs from the server's: any means meaning search stays off. */
export async function checkAgreement(pack: VectorPack, embedder: Embedder): Promise<string[]> {
  // No probes shipped proves nothing: treat it as not agreeing.
  if (pack.probes.length === 0) return ['(no probes shipped)'];
  if (pack.model !== embedder.model) return pack.probes.map((p) => p.text);
  const bad: string[] = [];
  for (const p of pack.probes) {
    const mine = await embedder.embed(p.text);
    if (cosine(unpackVector(p.vector, pack.dims), mine) < AGREEMENT_MIN_COSINE) bad.push(p.text);
  }
  return bad;
}

/**
 * Embeds one own exercise as it is saved (design: "own exercises are embedded on the phone when
 * saved"), so it is found by meaning straight away. Skips one whose text already has a vector. The
 * background pass (`embedOwnExercises`) still catches any that arrive from another phone.
 */
export async function embedSaved(store: MeaningStore, exercise: LibraryExercise, embedder: Embedder): Promise<boolean> {
  return embedOne(store, exercise, embedder);
}

/** Exercises being embedded now, per store, so a save and the background pass never embed one twice. */
const inFlight = new WeakMap<MeaningStore, Set<string>>();

/** Embeds one exercise unless it has a current vector or is being embedded already. */
async function embedOne(store: MeaningStore, exercise: LibraryExercise, embedder: Embedder): Promise<boolean> {
  const text = exerciseSearchText(exercise);
  const key = `${exercise.id}\n${text}`;
  let busy = inFlight.get(store);
  if (!busy) inFlight.set(store, (busy = new Set()));
  if (busy.has(key) || store.toEmbed([exercise]).length === 0) return false;
  busy.add(key);
  try {
    store.save(exercise, await embedder.embed(text));
    return true;
  } finally {
    busy.delete(key);
  }
}

/**
 * Embeds the user's own exercises that have no current vector, one at a time, so search can find
 * them by meaning. Stops when `signal` aborts (the model was unloaded or the user signed out).
 */
export async function embedOwnExercises(
  store: MeaningStore,
  items: readonly LibraryExercise[],
  embedder: Embedder,
  signal?: AbortSignal,
): Promise<number> {
  let done = 0;
  for (const e of store.toEmbed(items)) {
    if (signal?.aborted) break;
    // Skips one saved and embedded meanwhile, or being embedded now (useEmbedOnSave).
    if (await embedOne(store, e, embedder)) done++;
  }
  return done;
}
