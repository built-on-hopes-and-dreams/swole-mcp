import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Asked, RankWeights } from '../search-rank.ts';
import { textWords } from '../text-match.ts';
import { historyWeight, rankFoods, trigramQuery, weighFoods, wordQuery, type FoodCandidate, type FoodUse } from './search.ts';

const c = (id: string, name: string, o: Partial<FoodCandidate> = {}): FoodCandidate => ({ id, name, aliases: [], sourceId: 'cofid', familyId: null, familyMain: false, ...o });
const w: RankWeights = { typed: 0.6, steep: 10, turn: 0.2, named: 30, own: 0.05, use: 0, source: 0.05, also: 0.1, alsoNot: 0.1, many: 0, words: 0.2, common: 0.1, not: 1, left: 1, leftFrom: 0.3, near: 0.75, nearMeant: 0.6, least: 0.3, leastMeant: 0.5 };
const SOURCES = ['indian_set', 'cofid', 'usda_sr'];
/** A search read as a name, or as a description with these parts. */
const ask = (typed: string, o: Partial<Asked> = {}): Asked => ({ typed, wanted: typed, left: '', words: textWords(typed), says: [], want: new Float32Array(1), not: new Float32Array(1), name: 1, ...o });
const rank = (q: string | Asked, foods: FoodCandidate[], o: { history?: ReadonlyMap<string, FoodUse> } = {}) => {
  const asked = typeof q === 'string' ? ask(q) : q;
  return rankFoods(asked, weighFoods(asked, foods, w, SOURCES), w, o).map((r) => r.id);
};

test('queries: words as prefixes, punctuation and accents gone; trigrams of words of 3 letters or more', () => {
  assert.equal(wordQuery('Crème "brûlée", 2%'), '"creme"* "brulee"* "2"*');
  assert.equal(wordQuery('dal mak'), '"dal"* "mak"*');
  assert.equal(wordQuery('  ,, '), null);
  assert.equal(trigramQuery('dal'), '"dal"');
  assert.equal(trigramQuery('ab'), null);
});

test('just that before all of it before a slip, in any word order; nothing alike is no answer', () => {
  const foods = [c('tadka', 'Masoor dal tadka'), c('dal', 'Masoor dal'), c('pizza', 'Pizza')];
  for (const q of ['masoor dal', 'dal masoor']) assert.deepEqual(rank(q, foods), ['dal', 'tadka']);
  assert.equal(rank('masur daal', foods)[0], 'dal');
  assert.deepEqual(rank('qqq', foods), []);
  assert.deepEqual(rank('  ', foods), []);
});

test('the food of that very name comes before one that is also called that', () => {
  const foods = [c('canned', 'Soup, chicken, canned', { sourceId: 'indian_set', aliases: ['chicken soup'] }), c('soup', 'Chicken soup')];
  assert.deepEqual(rank('chicken soup', foods), ['soup', 'canned']);
});

test('a description lists the foods that are that, without what is to be left out', () => {
  const foods = [c('egg', 'Boiled egg', { fit: 1, against: 1 }), c('tofu', 'Tofu', { fit: 1 }), c('cake', 'Protein cake', { fit: 0.2 }), c('curry', 'Egg curry')];
  const asked = ask('protein but no egg', { wanted: 'protein', left: 'egg', want: Float32Array.of(0.9), not: Float32Array.of(0.9), name: 0 });
  assert.deepEqual(rank(asked, foods), ['tofu']);
  assert.deepEqual(rank({ ...asked, want: Float32Array.of(0.1), wanted: 'zzz', typed: 'zzz' }, [c('x', 'Milk')]), [], 'nothing surely read, nothing alike');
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
  assert.deepEqual(rank('egg boiled', foods), ['a-main']);
  assert.deepEqual(rank('anda', foods), ['a-alias', 'dish']);
  // What you log leads the foods that have the words, after the one called just that.
  const history = new Map([['dish', { daysAgo: [0, 0, 1] }]]);
  assert.equal(rank('anda', foods, { history })[0], 'a-alias');
  assert.equal(rank('and', foods, { history })[0], 'dish');
  const sources = [c('uk', 'Paneer', { sourceId: 'cofid' }), c('in', 'Paneer', { sourceId: 'indian_set' })];
  assert.equal(rank('paneer', sources)[0], 'in');
});

test('a food you made that has the words comes before the catalogue\u2019s, after the one called just that', () => {
  const foods = [c('rice', 'Rice'), c('fried', 'Rice fried'), c('mine', 'Amma chicken rice bowl', { mine: true })];
  assert.deepEqual(rank('rice', foods), ['rice', 'mine', 'fried']);
});
