// Food meaning vectors (lifestyle 2.5 search layer 2; ADR 0053): the catalogue foods embedded with the
// exact MiniLM ExecuTorch file the phone runs, the same model, steps and checks as the exercise
// vectors (scripts/catalog/vectors.ts, ADR 0027). Three steps, run where the model files can be
// downloaded (the owner's laptop):
//   1. npm run foods:embed -- texts /tmp/food-texts.json         every food's text (foodSearchText) + hash
//   2. python3 -I scripts/catalog/embed.py /tmp/food-texts.json <model.pte> <tokenizer.json> /tmp/food-vectors.json
//   3. npm run foods:embed -- pack /tmp/food-vectors.json        writes data/foods/vectors.json
// To tune the meaning blend (FOOD_MEANING, lifestyle 2.5: on the food golden set), embed the golden
// queries the same way and let the acceptance script search with them:
//   npm run foods:embed -- queries /tmp/golden-texts.json; python3 -I scripts/catalog/embed.py /tmp/golden-texts.json <model.pte> <tokenizer.json> /tmp/golden-vectors.json
//   npm run foods:accept -- --tune /tmp/golden-vectors.json
// then `npm run foods:build`, which puts the vectors in the food pack's food_search_vectors and writes
// supabase/seeds/20_foods_v<N>.vectors-<hash>.sql for the server. Until data/foods/vectors.json exists
// the pack has no vectors and search is words only (layer 1): the vectors are a missing input, not a
// second path. Once it exists, every food must have a current vector (`npm run foods:check` fails
// when a food's text changed since): embed again.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGREEMENT_PROBES, EMBEDDING_MODEL, foodSearchText, packVector, textHash, vectorPackSchema, type VectorPack } from '@swole/shared';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FOOD_VECTORS = join(root, 'data/foods/vectors.json');

export interface FoodText {
  id: string;
  name: string;
  aliases: readonly string[];
}

export interface VectorTexts {
  model: string;
  version: number;
  probes: string[];
  rows: { id: string; text: string; textHash: string }[];
}
export interface EmbeddedVectors {
  model: string;
  version: number;
  rows: Record<string, number[]>;
  probes: Record<string, number[]>;
}

export function foodVectorTexts(version: number, foods: readonly FoodText[]): VectorTexts {
  return {
    model: EMBEDDING_MODEL.id,
    version,
    probes: [...AGREEMENT_PROBES],
    rows: foods.map((f) => {
      const text = foodSearchText(f);
      return { id: f.id, text, textHash: textHash(text) };
    }),
  };
}

export function packFoodVectors(texts: VectorTexts, embedded: EmbeddedVectors): VectorPack {
  if (embedded.model !== texts.model) throw new Error(`vectors are for ${embedded.model}, expected ${texts.model}`);
  const check = (v: number[] | undefined, what: string) => {
    if (!v || v.length !== EMBEDDING_MODEL.dims) throw new Error(`${what}: expected ${EMBEDDING_MODEL.dims} values, got ${v?.length ?? 'none'}`);
    return v;
  };
  const rows: VectorPack['rows'] = {};
  for (const r of texts.rows) rows[r.id] = { ...packVector(check(embedded.rows[r.id], r.id)), textHash: r.textHash };
  return vectorPackSchema.parse({
    model: texts.model,
    dims: EMBEDDING_MODEL.dims,
    version: texts.version,
    rows,
    probes: texts.probes.map((text) => ({ text, vector: packVector(check(embedded.probes[text], `probe "${text}"`)) })),
  });
}

/** The shipped food vectors, or null before the first embedding. */
export function readFoodVectors(path = FOOD_VECTORS): VectorPack | null {
  return existsSync(path) ? vectorPackSchema.parse(JSON.parse(readFileSync(path, 'utf8'))) : null;
}

/** Foods with no vector, or whose text changed since theirs was made; and a model the phone doesn't run. */
export function foodVectorProblems(pack: VectorPack, foods: readonly FoodText[]): string[] {
  const problems: string[] = [];
  if (pack.model !== EMBEDDING_MODEL.id || pack.dims !== EMBEDDING_MODEL.dims) problems.push(`vectors are for ${pack.model} (${pack.dims}), the phone runs ${EMBEDDING_MODEL.id} (${EMBEDDING_MODEL.dims})`);
  const stale = foods.filter((f) => pack.rows[f.id]?.textHash !== textHash(foodSearchText(f))).map((f) => f.id);
  if (stale.length) problems.push(`${stale.length} foods need new vectors (npm run foods:embed): ${stale.slice(0, 10).join(', ')}`);
  return problems;
}

async function main() {
  // build.ts imports this file; the command line reads it lazily.
  const { buildFoods, vectorFoods } = await import('./build.ts');
  const [cmd, file] = process.argv.slice(2);
  const build = buildFoods();
  if (cmd === 'texts' && file) {
    writeFileSync(file, JSON.stringify(foodVectorTexts(build.version, vectorFoods(build.foods))));
    console.log(`wrote ${file}: ${vectorFoods(build.foods).length} foods to embed`);
  } else if (cmd === 'pack' && file) {
    const pack = packFoodVectors(foodVectorTexts(build.version, vectorFoods(build.foods)), JSON.parse(readFileSync(file, 'utf8')) as EmbeddedVectors);
    writeFileSync(FOOD_VECTORS, `${JSON.stringify(pack)}\n`);
    console.log(`wrote ${Object.keys(pack.rows).length} vectors to ${FOOD_VECTORS}; now run npm run foods:build`);
  } else if (cmd === 'queries' && file) {
    const golden = (JSON.parse(readFileSync(join(root, 'data/foods/golden.json'), 'utf8')) as { queries: { q: string }[] }).queries;
    const texts: VectorTexts = { model: EMBEDDING_MODEL.id, version: build.version, probes: [], rows: golden.map((g) => ({ id: g.q, text: g.q, textHash: textHash(g.q) })) };
    writeFileSync(file, JSON.stringify(texts));
    console.log(`wrote ${file}: ${golden.length} golden queries to embed`);
  } else if (cmd === 'check') {
    const pack = readFoodVectors();
    const problems = pack ? foodVectorProblems(pack, vectorFoods(build.foods)) : [];
    if (problems.length) {
      console.error(`Food vectors:\n  ${problems.join('\n  ')}`);
      process.exit(1);
    }
    console.log(pack ? 'food vectors are current' : 'no food vectors made yet: search is words only');
  } else {
    console.error('usage: embed.ts texts <out.json> | pack <vectors.json> | queries <out.json> | check');
    process.exit(2);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) void main();
