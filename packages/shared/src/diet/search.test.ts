import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyWeight, rankFoods, trigramQuery, wordQuery, type FoodCandidate, type FoodWeights } from './search.ts';

const c = (id: string, name: string, o: Partial<FoodCandidate> = {}): FoodCandidate => ({ id, name, aliases: [], sourceId: 'cofid', familyId: null, familyMain: false, ...o });
const w: FoodWeights = { typed: 0.6, name: 0.05, use: 0, source: 0.05, near: 0.75, least: 0.27 };

test('queries: words as prefixes, punctuation and accents gone; trigrams of words of 3 letters or more', () => {
  assert.equal(wordQuery('Crème "brûlée", 2%'), '"creme"* "brulee"* "2"*');
  assert.equal(wordQuery('dal mak'), '"dal"* "mak"*');
  assert.equal(wordQuery('  ,, '), null);
  assert.equal(trigramQuery('dal'), '"dal"');
  assert.equal(trigramQuery('ab'), null);
});

test('just that before all of it before a slip, in any word order; nothing alike is no answer', () => {
  const foods = [c('tadka', 'Masoor dal tadka'), c('dal', 'Masoor dal'), c('pizza', 'Pizza')];
  for (const q of ['masoor dal', 'dal masoor']) assert.deepEqual(rankFoods(q, foods, w).map((r) => r.id), ['dal', 'tadka']);
  assert.equal(rankFoods('masur daal', foods, w)[0]!.id, 'dal');
  assert.deepEqual(rankFoods('qqq', foods, w), []);
  assert.deepEqual(rankFoods('  ', foods, w), []);
});

test('the food of that very name comes before one that is also called that', () => {
  const foods = [c('canned', 'Soup, chicken, canned', { sourceId: 'indian_set', aliases: ['chicken soup'] }), c('soup', 'Chicken soup')];
  assert.deepEqual(rankFoods('chicken soup', foods, w).map((r) => r.id), ['soup', 'canned']);
});

test('meaning: its finds follow only when no food has all of what was typed', () => {
  const foods = [c('curd', 'Curd'), c('milk', 'Milk, whole')];
  const meaning = new Map([['curd', 0.9], ['milk', 0.1]]);
  assert.deepEqual(rankFoods('yogurt', foods, w, { meaning }).map((r) => r.id), ['curd']);
  assert.deepEqual(rankFoods('milk', foods, w, { meaning }).map((r) => r.id), ['milk']);
});

test('history: more uses and more recent uses weigh more, never past 1', () => {
  assert.equal(historyWeight(undefined), 0);
  assert.ok(historyWeight({ daysAgo: [0] }) > historyWeight({ daysAgo: [60] }));
  assert.ok(historyWeight({ daysAgo: [0, 1, 2] }) > historyWeight({ daysAgo: [0] }));
  assert.ok(historyWeight({ daysAgo: Array(500).fill(0) }) < 1);
});

test('rank: one food per family (the best-matching member, the main among equals), the region order, history', () => {
  const foods = [
    c('a-main', 'Egg, boiled', { familyId: 'fam-e', familyMain: true }),
    c('a-alias', 'Egg, boiled', { familyId: 'fam-e', sourceId: 'usda_sr', aliases: ['anda'] }),
    c('dish', 'Anda curry', { sourceId: 'indian_set' }),
  ];
  assert.deepEqual(rankFoods('egg boiled', foods, w).map((r) => r.id), ['a-main']);
  assert.deepEqual(rankFoods('anda', foods, w).map((r) => r.id), ['a-alias', 'dish']);
  // What you log leads the foods that have the words, after the one called just that.
  const history = new Map([['dish', { daysAgo: [0, 0, 1] }]]);
  assert.equal(rankFoods('anda', foods, w, { history })[0]!.id, 'a-alias');
  assert.equal(rankFoods('and', foods, w, { history })[0]!.id, 'dish');
  const sources = [c('uk', 'Paneer', { sourceId: 'cofid' }), c('in', 'Paneer', { sourceId: 'indian_set' })];
  assert.equal(rankFoods('paneer', sources, w)[0]!.id, 'in');
});

test('a food you made that has the words comes before the catalogue\u2019s, after the one called just that', () => {
  const foods = [c('rice', 'Rice'), c('fried', 'Rice fried'), c('mine', 'Amma chicken rice bowl', { mine: true })];
  assert.deepEqual(rankFoods('rice', foods, w).map((r) => r.id), ['rice', 'mine', 'fried']);
});
