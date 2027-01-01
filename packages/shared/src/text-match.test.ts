import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTextIndex, otherWays, textPieces, textWords } from './text-match.ts';

const items = [['Incline Dumbbell Press', 'incline db press'], ['Incline Dumbbell Curl'], ['Crème brûlée'], ['दाल', 'dal']];
const w = { typed: 0.8, least: 0.2 };
const index = createTextIndex(items);
const best = (q: string) => [...index.find(q, w)].sort((a, b) => b[1].match - a[1].match)[0];

test('words: any case, accents and signs, and letters of any script', () => {
  assert.deepEqual(textWords('Crème-Brûlée, 3.5%'), ['creme', 'brulee', '3', '5']);
  assert.ok(textPieces('दाल').size > 0);
});

test('just what was typed is 1, in any word order; a slip or half a word is less but still finds it', () => {
  assert.deepEqual(best('press dumbbell incline'), [0, { match: 1, title: 0, whole: true }]);
  assert.deepEqual(best('incline db press'), [0, { match: 1, title: 1, whole: true }]);
  for (const q of ['inclien dumbel press', 'incline dumbbell pr']) assert.ok(best(q)![0] === 0 && best(q)![1].match < 1, q);
  assert.equal(best('creme brulee')![0], 2);
  assert.equal(best('दाल')![0], 3);
});

test('one letter finds what has a word beginning with it, and nothing is found for signs alone', () => {
  assert.deepEqual([...index.find('i', w).keys()].sort(), [0, 1]);
  assert.equal(index.find(' - ', w).size, 0);
});

test('a search leaves nothing behind for the next one', () => {
  const once = JSON.stringify([...index.find('incline', w)]);
  index.find('dumbbell curl', w);
  assert.equal(JSON.stringify([...index.find('incline', w)]), once);
});

test('a name nobody wrote searches for goes by the words that stand for each other', () => {
  assert.deepEqual(otherWays('My DB row', { db: ['dumbbell'] }), ['my dumbbell row']);
});
