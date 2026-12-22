/**
 * Food search by meaning on the phone (lifestyle 2.5 layer 2, ADR 0053): every food the user can find
 * by words is found by meaning too, with one model and one index. The catalogue foods' vectors ship in
 * the food pack (`cat.food_search_vectors`, made with `npm run foods:embed` from the exact MiniLM file
 * the phone runs); the user's own foods are embedded on the phone with that same model as they are
 * saved, and kept in the phone-only `food_vectors`. A vector is used only when it is of the phone's
 * model and was made from the food's current text (its `textHash`), so a renamed food is never found
 * by its old meaning. With no vectors the index is empty and search is words alone: the vectors are a
 * missing input, not a second path. Log food, the pickers and Describe all ask it through
 * `foodMeaningSource`. RN-free.
 */
import { CATALOGUE_ACCOUNT, EMBEDDING_MODEL, FOOD_MEANING, foodSearchText, packVector, packedVectorSchema, textHash, unpackVector } from '@swole/shared';
import type { SqlDb } from './sqlite';

export interface FoodMeaningIndex {
  /** How many foods have a current vector (catalogue and own). */
  readonly size: number;
  /** The foods closest to the query, from `floor` (FOOD_MEANING.floor) up and at most FOOD_MEANING.candidates, with their cosine. */
  nearest: (query: ArrayLike<number>, floor?: number) => Map<string, number>;
}

/** The phone's model, as food search needs it. */
export interface FoodEmbedder {
  readonly model: string;
  embed: (text: string) => Promise<Float32Array>;
}

const unit = (v: Float32Array): Float32Array => {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i]! * v[i]!;
  n = Math.sqrt(n);
  if (n > 0) for (let i = 0; i < v.length; i++) v[i]! /= n;
  return v;
};

/** A stored vector as a unit vector, or null when this app can't read it (skipped, never mixed in). */
function readVector(scale: unknown, data: unknown): Float32Array | null {
  const p = packedVectorSchema.safeParse({ scale, data });
  if (!p.success) return null;
  try {
    return unit(unpackVector(p.data, EMBEDDING_MODEL.dims));
  } catch {
    return null;
  }
}

/** The text a food is embedded from: its current name and aliases (own foods have none), as the catalogue's. */
const textOf = (name: string, aliases: string | null) => foodSearchText({ name, aliases: aliases ? aliases.split('\n') : [] });

/** The catalogue part: one per catalogue file and food release, rebuilt when a release arrives. */
const cache = new WeakMap<SqlDb, { rev: number; model: string; ids: string[]; vecs: Float32Array[] }>();

function catalogueVectors(sql: SqlDb, rev: number, model: string): { ids: string[]; vecs: Float32Array[] } {
  const hit = cache.get(sql);
  if (hit && hit.rev === rev && hit.model === model) return hit;
  const rows = sql.getAllSync<{ food_id: string; text_hash: string; scale: number; data: string; name: string; aliases: string | null }>(
    `SELECT v.food_id, v.text_hash, v.scale, v.data, r.name,
       (SELECT group_concat(a.alias, char(10)) FROM cat.food_aliases a WHERE a.owner_id = f.owner_id AND a.food_id = f.id) AS aliases
     FROM cat.food_search_vectors v
     JOIN cat.foods f ON f.owner_id = v.owner_id AND f.id = v.food_id AND f.archived_at IS NULL
     JOIN cat.food_revisions r ON r.owner_id = f.owner_id AND r.food_id = f.id AND r.revision = f.current_revision
     WHERE v.owner_id = ? AND v.model = ?`,
    CATALOGUE_ACCOUNT,
    model,
  );
  const ids: string[] = [];
  const vecs: Float32Array[] = [];
  for (const r of rows) {
    if (r.text_hash !== textHash(textOf(r.name, r.aliases))) continue;
    const v = readVector(r.scale, r.data);
    if (!v) continue;
    ids.push(r.food_id);
    vecs.push(v);
  }
  const out = { rev, model, ids, vecs };
  cache.set(sql, out);
  return out;
}

/** The user's live own foods (foods, recipes, supplements) with their current text. */
function ownFoods(sql: SqlDb, owner: string): { id: string; text: string }[] {
  return sql
    .getAllSync<{ id: string; name: string }>(
      `SELECT f.id AS id, r.name AS name FROM main.foods f
       JOIN main.food_revisions r ON r.owner_id = f.owner_id AND r.food_id = f.id AND r.revision = f.current_revision
       WHERE f.owner_id = ? AND f.archived_at IS NULL`,
      owner,
    )
    .map((r) => ({ id: r.id, text: textOf(r.name, null) }));
}

/** The own foods' vectors made from their current text by `model` (few: read whole each time, so a rename or a new vector counts at once). */
function ownVectors(sql: SqlDb, owner: string, model: string): { ids: string[]; vecs: Float32Array[] } {
  const stored = new Map(
    sql.getAllSync<{ food_id: string; text_hash: string; vector: string }>('SELECT food_id, text_hash, vector FROM main.food_vectors WHERE model = ?', model).map((r) => [r.food_id, r]),
  );
  const ids: string[] = [];
  const vecs: Float32Array[] = [];
  for (const f of ownFoods(sql, owner)) {
    const s = stored.get(f.id);
    if (!s || s.text_hash !== textHash(f.text)) continue;
    const p = JSON.parse(s.vector) as { scale?: unknown; data?: unknown };
    const v = readVector(p.scale, p.data);
    if (!v) continue;
    ids.push(f.id);
    vecs.push(v);
  }
  return { ids, vecs };
}

/** The meaning index over the catalogue's and the user's own foods, for `model`. */
export function foodMeaningIndex(sql: SqlDb, owner: string, rev: number, model: string): FoodMeaningIndex {
  const cat = catalogueVectors(sql, rev, model);
  const own = ownVectors(sql, owner, model);
  return indexOf([...cat.ids, ...own.ids], [...cat.vecs, ...own.vecs]);
}

/** The catalogue's part alone (the golden-set tuning, scripts/foods/accept.ts, runs on a catalogue with no user). */
export function catalogueMeaningIndex(sql: SqlDb, rev: number, model: string): FoodMeaningIndex {
  const cat = catalogueVectors(sql, rev, model);
  return indexOf(cat.ids, cat.vecs);
}

function indexOf(ids: readonly string[], vecs: readonly Float32Array[]): FoodMeaningIndex {
  return {
    size: ids.length,
    nearest: (query, floor = FOOD_MEANING.floor) => {
      const q = unit(Float32Array.from(query));
      const all: [string, number][] = [];
      for (let i = 0; i < ids.length; i++) {
        const v = vecs[i]!;
        let dot = 0;
        for (let j = 0; j < v.length; j++) dot += v[j]! * q[j]!;
        if (dot >= floor) all.push([ids[i]!, dot]);
      }
      return new Map(all.sort((a, b) => b[1] - a[1]).slice(0, FOOD_MEANING.candidates));
    },
  };
}

/** Own foods with no vector of `model` for their current text: the phone embeds these itself. */
export function ownFoodsToEmbed(sql: SqlDb, owner: string, model: string): { id: string; text: string }[] {
  const have = new Map(sql.getAllSync<{ food_id: string; text_hash: string }>('SELECT food_id, text_hash FROM main.food_vectors WHERE model = ?', model).map((r) => [r.food_id, r.text_hash]));
  return ownFoods(sql, owner).filter((f) => have.get(f.id) !== textHash(f.text));
}

/**
 * Embeds the user's own foods that have no current vector, one at a time, with the same model the
 * query is embedded by; a vector of a food that is gone is dropped. Stops when `signal` aborts (the
 * model was unloaded, the user signed out). Resolves how many it embedded.
 */
export async function embedOwnFoods(sql: SqlDb, owner: string, embedder: FoodEmbedder, signal?: AbortSignal): Promise<number> {
  sql.runSync(`DELETE FROM main.food_vectors WHERE food_id NOT IN (SELECT id FROM main.foods WHERE owner_id = ? AND archived_at IS NULL)`, owner);
  let done = 0;
  for (const f of ownFoodsToEmbed(sql, owner, embedder.model)) {
    if (signal?.aborted) break;
    const v = await embedder.embed(f.text);
    if (signal?.aborted) break;
    sql.runSync(
      `INSERT INTO main.food_vectors (food_id, model, text_hash, vector) VALUES (?, ?, ?, ?)
       ON CONFLICT (food_id) DO UPDATE SET model = excluded.model, text_hash = excluded.text_hash, vector = excluded.vector`,
      f.id,
      embedder.model,
      textHash(f.text),
      JSON.stringify(packVector(v)),
    );
    done++;
  }
  return done;
}

/** Where a food query's meaning comes from: the query embedded by the phone's model against this index. */
export interface FoodMeaningSource {
  /**
   * The foods nearest `query` by meaning with their cosine; null when no food has a vector or the
   * lookup failed (logged): search is then words alone. Never rejects.
   */
  nearest: (query: string) => Promise<ReadonlyMap<string, number> | null>;
}

/**
 * The one meaning path for food queries (Log food, the pickers, Describe), so a failed lookup is met
 * the same way everywhere: logged, and the query searched by words alone.
 */
export function foodMeaningSource(sql: SqlDb, owner: string, catalogRev: () => number, embedder: FoodEmbedder): FoodMeaningSource {
  return {
    nearest: async (query) => {
      const text = query.trim();
      if (!text) return null;
      try {
        const index = foodMeaningIndex(sql, owner, catalogRev(), embedder.model);
        if (index.size === 0) return null;
        return index.nearest(await embedder.embed(text));
      } catch (e) {
        console.warn('[meaning] food query embedding failed:', e);
        return null;
      }
    },
  };
}
