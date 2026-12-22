/**
 * Food search by meaning on the phone (lifestyle 2.5 layer 2, ADR 0053): the catalogue foods' vectors
 * shipped in the food pack (`cat.food_search_vectors`, made with `npm run foods:embed` from the exact
 * MiniLM file the phone runs) against the query's vector from the phone's model. A vector is used only
 * when it is of the phone's model and was made from the food's current text (its `textHash`), so a
 * renamed food is never found by its old meaning. A pack without vectors gives an empty index, and
 * search is words alone: the vectors are a missing input, not a second path. RN-free.
 */
import { CATALOGUE_ACCOUNT, EMBEDDING_MODEL, FOOD_MEANING, foodSearchText, packedVectorSchema, textHash, unpackVector } from '@swole/shared';
import type { SqlDb } from './sqlite';

export interface FoodMeaningIndex {
  /** How many foods have a current vector. */
  readonly size: number;
  /** The foods closest to the query, from `floor` (FOOD_MEANING.floor) up and at most FOOD_MEANING.candidates, with their cosine. */
  nearest: (query: ArrayLike<number>, floor?: number) => Map<string, number>;
}

const unit = (v: Float32Array): Float32Array => {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i]! * v[i]!;
  n = Math.sqrt(n);
  if (n > 0) for (let i = 0; i < v.length; i++) v[i]! /= n;
  return v;
};

/** One index per catalogue file and food release: rebuilt when a release arrives. */
const cache = new WeakMap<SqlDb, { rev: number; model: string; index: FoodMeaningIndex }>();

export function foodMeaningIndex(sql: SqlDb, rev: number, model: string = EMBEDDING_MODEL.id): FoodMeaningIndex {
  const hit = cache.get(sql);
  if (hit && hit.rev === rev && hit.model === model) return hit.index;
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
    if (r.text_hash !== textHash(foodSearchText({ name: r.name, aliases: r.aliases ? r.aliases.split('\n') : [] }))) continue;
    const p = packedVectorSchema.safeParse({ scale: r.scale, data: r.data });
    // A vector this app can't read is skipped, never mixed in.
    if (!p.success) continue;
    try {
      vecs.push(unit(unpackVector(p.data, EMBEDDING_MODEL.dims)));
      ids.push(r.food_id);
    } catch {
      continue;
    }
  }
  const index: FoodMeaningIndex = {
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
  cache.set(sql, { rev, model, index });
  return index;
}
