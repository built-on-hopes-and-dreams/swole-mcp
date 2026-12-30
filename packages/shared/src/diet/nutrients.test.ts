import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DIET } from '../lifestyle-constants.ts';
import { LABEL_NUTRIENTS, NUTRIENT_GROUPS, NUTRIENT_IDS, groupNutrients, orderNutrients } from './nutrients.ts';

test('every nutrient is in one group, once', () => {
  assert.deepEqual(NUTRIENT_GROUPS.flatMap((g): string[] => [...g.nutrients]).sort(), [...NUTRIENT_IDS].sort());
});

test('some of them keep the groups and the order, whatever order they come in; empty groups are left out', () => {
  const groups = groupNutrients(['vitamin_b12_ug', 'iron_mg', 'fibre_g', 'sodium_mg', 'protein_g']);
  assert.deepEqual(groups.map((g) => [g.label, g.nutrients.map((n) => n.id)]), [
    ['Macros', ['protein_g', 'fibre_g']],
    ['Minerals', ['sodium_mg', 'iron_mg']],
    ['Vitamins', ['vitamin_b12_ug']],
  ]);
  assert.throws(() => groupNutrients(['iron_mg', 'bogus_mg']), /bogus_mg/);
  assert.deepEqual(orderNutrients(['iron_mg', 'protein_g']).map((n) => n.label), ['Protein', 'Iron']);
  assert.equal(orderNutrients(Object.values(DIET.pinnedByDiet).flat()).length, new Set(Object.values(DIET.pinnedByDiet).flat()).size);
});

test("what a food's form always shows leads its group, so the rest opens under it", () => {
  const always = new Set<string>(LABEL_NUTRIENTS);
  for (const g of NUTRIENT_GROUPS) {
    const lead = g.nutrients.filter((id) => always.has(id));
    assert.deepEqual(g.nutrients.slice(0, lead.length), lead, g.label);
  }
});
