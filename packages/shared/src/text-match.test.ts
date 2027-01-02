import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTextIndex, textPieces, textWords } from './text-match.ts';

const items = [['Incline Dumbbell Press', 'incline db press'], ['Incline Dumbbell Curl'], ['Crème brûlée'], ['दाल', 'dal']];
const w = { typed: 0.8 };
const index = createTextIndex(items);
const found = (q: string) => {
  const r = index.find(q, w);
  return items.map((_, at) => ({ at, match: r.match[at]!, title: r.title[at]!, whole: r.whole[at] === 1 })).filter((x) => x.match > 0).sort((a, b) => b.match - a.match);
};

test('words: any case, accents and signs, and letters of any script', () => {
  assert.deepEqual(textWords('Crème-Brûlée, 3.5%'), ['creme', 'brulee', '3', '5']);
  assert.ok(textPieces('दाल').size > 0);
});

test('just what was typed is 1, in any word order; a slip or half a word is less but still finds it', () => {
  assert.deepEqual(found('press dumbbell incline')[0], { at: 0, match: 1, title: 0, whole: true });
  assert.deepEqual(found('incline db press')[0], { at: 0, match: 1, title: 1, whole: true });
  for (const q of ['inclien dumbel press', 'incline dumbbell pr']) assert.ok(found(q)[0]!.at === 0 && found(q)[0]!.match < 1, q);
  assert.equal(found('creme brulee')[0]!.at, 2);
  assert.equal(found('दाल')[0]!.at, 3);
});

test('one letter finds what has a word beginning with it, and nothing is found for signs alone', () => {
  assert.deepEqual(found('i').filter((x) => x.whole).map((x) => x.at), [0, 1]);
  assert.equal(found(' - ').length, 0);
});

test('a search leaves nothing behind for the next one', () => {
  const once = JSON.stringify(found('incline'));
  found('dumbbell curl');
  assert.equal(JSON.stringify(found('incline')), once);
});
