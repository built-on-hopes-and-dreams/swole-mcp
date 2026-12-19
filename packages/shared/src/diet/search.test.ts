import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyWeight, rankFoods, searchWords, textMatch, trigramQuery, wordQuery, type FoodCandidate } from './search.ts';

const c = (id: string, name: string, o: Partial<FoodCandidate> = {}): FoodCandidate => ({ id, name, aliases: [], sourceId: 'cofid', familyId: null, familyMain: false, ...o });

test('queries: words as prefixes, punctuation and accents gone; trigrams of words of 3 letters or more', () => {
  assert.deepEqual(searchWords('Crème "brûlée", 2%'), ['creme', 'brulee', '2']);
  assert.equal(wordQuery('dal mak'), '"dal"* "mak"*');
  assert.equal(wordQuery('  ,, '), null);
  assert.equal(trigramQuery('dal'), '"dal"');
  assert.equal(trigramQuery('ab'), null);
});

test('match: exact over prefix over every word over a spelling variant', () => {
  const exact = textMatch('masoor dal', 'Masoor dal');
  const prefix = textMatch('masoor dal', 'Masoor dal tadka');
  const words = textMatch('dal masoor', 'Masoor dal tadka');
  const spelling = textMatch('masur daal', 'Masoor dal');
  assert.ok(exact > prefix && prefix > words && words > spelling && spelling > 0, `${exact} ${prefix} ${words} ${spelling}`);
  assert.equal(textMatch('pizza', 'Masoor dal'), 0);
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
  assert.deepEqual(rankFoods('egg boiled', foods).map((r) => r.id), ['a-main']);
  assert.deepEqual(rankFoods('anda', foods).map((r) => r.id), ['a-alias', 'dish']);
  assert.equal(rankFoods('anda', foods, { history: new Map([['dish', { daysAgo: [0, 0, 1] }]]) })[0]!.id, 'dish');
  const sources = [c('uk', 'Paneer', { sourceId: 'cofid' }), c('in', 'Paneer', { sourceId: 'indian_set' })];
  assert.equal(rankFoods('paneer', sources)[0]!.id, 'in');
});
