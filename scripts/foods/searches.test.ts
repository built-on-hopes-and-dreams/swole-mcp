// Food search as people use it, through the phone's own code on the shipped pack: the searches written by a language model
// (food-searches.json) put the everyday food first, and the sets nobody tuned on keep what they reached.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { foodSearches, searchFoods } from '../../apps/mobile/src/data/foodSearch.ts';
import type { SqlDb } from '../../apps/mobile/src/data/sqlite.ts';
import { catalogueFromPack } from './accept.ts';
import { PACK } from './build.ts';
import { commonFoods, foodSet, measureFoods, staleFoods } from './searches.ts';

let sql: SqlDb;
before(() => {
  sql = catalogueFromPack(PACK);
});
const names = (q: string) =>
  searchFoods(sql, '00000000-0000-4000-8000-000000000001', q).map((r) => sql.getFirstSync<{ name: string }>('SELECT r.name FROM cat.foods f JOIN cat.food_revisions r ON r.owner_id = f.owner_id AND r.food_id = f.id AND r.revision = f.current_revision WHERE f.id = ?', r.id)!.name);

test('searches nobody tuned on: 9 in 10 put a right food first, and nearly all in the first three', () => {
  const r = measureFoods(sql, foodSearches(), foodSet('test'));
  assert.ok(r.first / r.of >= 0.9 && r.top3 / r.of >= 0.95, JSON.stringify(r));
});

test('everyday words, slips and half-typed ones find the food itself', () => {
  for (const [q, want] of [['egg', /^(Egg,|Chicken egg|Boiled egg)/], ['2 eggs', /egg/i], ['milk', /milk/i], ['chapathi', /roti/i], ['panner', /paneer/i], ['chiken', /chicken/i], ['chikn', /chicken/i], ['dahi', /^Dahi$/], ['chiken brest', /chicken breast/i], ['ric', /rice/i]] as const)
    assert.match(names(q)[0] ?? '(nothing)', want, q);
});

test('a food is never missing under its own name', () => {
  for (const q of ['Chocolate', 'Plain rice', 'Paneer tikka']) assert.ok(names(q).slice(0, 3).includes(q), q);
});

test('nothing is made up: letters that are no food find none', () => {
  assert.deepEqual(names('zzqx'), []);
  assert.deepEqual(names('   '), []);
});

test('every common food has its searches, and one renamed since needs them again', () => {
  const s = foodSearches();
  const foods = commonFoods(sql);
  assert.deepEqual(staleFoods(s, foods), []);
  assert.deepEqual(staleFoods(s, [{ ...foods[0]!, name: 'Another name' }]).length, 1);
});
