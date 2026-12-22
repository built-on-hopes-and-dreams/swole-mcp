// The food meaning blend's tuning (lifestyle 2.5 layer 2: "tuned on a food golden set"): on a pack
// with vectors and golden queries with theirs, the tuning searches through the phone's own code and
// picks the blend that finds the most expected foods in the top 3.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AGREEMENT_PROBES, EMBEDDING_MODEL } from '@swole/shared';
import { TUNE_GRID, tuneMeaning } from './accept.ts';
import { EMPTY_LOCK, buildFoods, vectorFoods, writePack, type Item } from './build.ts';
import { foodVectorTexts, packFoodVectors } from './embed.ts';

const item = (id: string, name: string): Item => ({
  id, kind: 'food', sourceId: 'cofid', sourceRef: null, name, basisAmount: 100, basisUnit: 'g', yieldG: null, servings: null,
  values: { energy_j: 600_000, protein_g: 12 }, ingredients: [], sourceNote: null, portions: [], aliases: [],
  familyId: null, familyMain: false, replacedBy: null, retired: false,
});
const axis = (i: number, w = 1, j2?: number, w2 = 0) => Array.from({ length: EMBEDDING_MODEL.dims }, (_, j) => (j === i ? w : j === j2 ? w2 : 0));

test('tuning the meaning blend on the golden set picks a blend that finds a food by meaning alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swole-tune-'));
  try {
    const items = [item('f-cofid-curd', 'Curd'), item('f-cofid-milk', 'Milk, whole'), item('f-cofid-rice', 'Rice, boiled')];
    const plain = buildFoods({ items, lock: EMPTY_LOCK, retired: [], replacements: {}, today: '2026-12-01', vectors: null });
    const texts = foodVectorTexts(plain.version, vectorFoods(plain.foods));
    const vectors = packFoodVectors(texts, {
      model: texts.model,
      version: texts.version,
      rows: { 'f-cofid-curd': axis(0), 'f-cofid-milk': axis(1), 'f-cofid-rice': axis(2) },
      probes: Object.fromEntries(AGREEMENT_PROBES.map((p) => [p, axis(3)])),
    });
    writePack(buildFoods({ items, lock: EMPTY_LOCK, retired: [], replacements: {}, today: '2026-12-01', vectors }), join(dir, 'pack.db'));
    writeFileSync(join(dir, 'golden.json'), JSON.stringify({ queries: [{ q: 'yogurt', expect: ['f-cofid-curd'] }, { q: 'milk', expect: ['f-cofid-milk'] }] }));
    // "yogurt" is close to curd (cosine about 0.93); "milk" is found by its word.
    const queries = { model: EMBEDDING_MODEL.id, rows: { yogurt: axis(0, 0.9, 1, 0.35), milk: axis(1) } };
    const lines: string[] = [];
    const best = tuneMeaning(queries, (s) => lines.push(s), join(dir, 'pack.db'), join(dir, 'golden.json'));
    assert.equal(best.rate, 1);
    assert.equal(lines.length, TUNE_GRID.weights.length * TUNE_GRID.floors.length + 1, 'every blend reported, then the best');
    assert.ok((TUNE_GRID.weights as readonly number[]).includes(best.weight) && (TUNE_GRID.floors as readonly number[]).includes(best.floor));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
