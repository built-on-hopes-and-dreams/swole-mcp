import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TraitTable, nameness, nearOf, packTraits, readAsked, scoreOf, unpackTraits, type Evidence, type RankWeights } from './search-rank.ts';
import { createSearchReader, type SearchReader, type SearchReaderModel } from './search-reader.ts';

const w: RankWeights = { typed: 0.8, steep: 10, turn: 0.7, named: 4, own: 0.05, use: 0.1, source: 0, also: 0.2, alsoNot: 0.2, many: 0.1, words: 0.2, common: 0.1, not: 1, left: 1, leftFrom: 0.3, near: 0.9, nearMeant: 0.6, least: 0.4, leastMeant: 0.5 };
const nothing: Evidence = { typed: 0, wanted: 0, left: 0, own: false, fit: 0, against: 0, use: 0, source: 0 };

test('traits go into a file as one letter each and come back', () => {
  const all = Array.from({ length: 78 }, (_, i) => i);
  assert.deepEqual(unpackTraits(packTraits(all)), all);
  assert.equal(JSON.stringify(packTraits(all)).length, all.length + 2, 'none needs a backslash');
});

test('an item has the share of the wishes it fulfils, and the surest thing it should not have', () => {
  const t = new TraitTable(3, (i) => [[[0, 1], [1, 1]], [[0, 1]], [[2, 1]]][i] as [number, number][]);
  const fit = t.fit(Float32Array.of(1, 1, 0), { many: 0 });
  assert.deepEqual([...fit], [1, 0.5, 0]);
  assert.ok(Math.abs(t.against(Float32Array.of(0, 0.9, 0.2))[0]! - 0.9) < 1e-6);
  assert.equal(t.against(Float32Array.of(0, 0, 0.9))[0], 0);
});

test('a name goes by its letters, a description by what it means, and what is left out falls behind', () => {
  const name = nameness({ name: 1 }, 1, w);
  const meant = nameness({ name: 0 }, 0.3, w);
  assert.ok(name > 0.95 && meant < 0.05);
  const spelt = { ...nothing, typed: 0.9, fit: 0.1 };
  const fits = { ...nothing, typed: 0.3, fit: 1 };
  assert.ok(scoreOf(spelt, name, w) > scoreOf(fits, name, w) && scoreOf(fits, meant, w) > scoreOf(spelt, meant, w));
  assert.ok(scoreOf({ ...fits, against: 1 }, meant, w) < scoreOf({ ...fits, fit: 0.5 }, meant, w));
  assert.ok(nearOf(1, w) === w.near && nearOf(0, w) === w.nearMeant);
});

test('what was typed is split into what is wanted and what is left out', () => {
  const reader: SearchReader = { traits: [], traitsOf: () => new Float32Array(0), read: () => ({ words: ['chest', 'but', 'no', 'press'], says: [1, 0, 0, 2], want: new Float32Array(0), not: new Float32Array(0), name: 0 }) };
  const a = readAsked(reader, 'chest but no press');
  assert.deepEqual([a.wanted, a.left], ['chest', 'press']);
});

test('the network runs as its numbers say: words by their pieces, gates, and the strongest evidence', () => {
  // One number a word, one of memory: every table is known, so the answer can be worked out by hand.
  const row = (data: number[][]) => ({ shape: [data.length, data[0]!.length], scale: data.map(() => 1), data: btoa(String.fromCharCode(...data.flat().map((x) => x & 255))) });
  const list = (data: number[]) => ({ ...row([data]), shape: [data.length] });
  const model: SearchReaderModel = {
    traits: ['a', 'b'], words: 3, pieces: 24,
    tensors: { e: row([[0], [1]]), fx: row([[0, 0, 1]]), fh: row([[0, 0, 0]]), f0: list([0, 0, 0]), bx: row([[0, 0, 0]]), bh: row([[0, 0, 0]]), b0: list([0, 0, 0]), k: row([[1], [0], [0]]), qw: row([[1], [0]]), cw: list([0, -5]), qn: row([[0], [0]]), cn: list([-5, -5]), qa: row([[0], [0]]), ca: list([0, 0]), qm: row([[0]]), cm: list([0]), t: row([[0, 0, 0], [0, 0, 0], [0, 1, 0]]), t0: list([0, 0, 0]) },
  };
  const r = createSearchReader(model).read('ab');
  // '<ab>' has the word itself, three pieces of two letters, two of three and one of four: 7 pieces of 1, over √7.
  const word = 7 / Math.sqrt(7);
  const state = 0.5 * Math.tanh(word);
  const sig = (x: number) => 1 / (1 + Math.exp(-x));
  assert.ok(Math.abs(r.want[0]! - sig(Math.tanh(state))) < 1e-5);
  assert.ok(Math.abs(r.want[1]! - sig(-5)) < 1e-5);
  assert.deepEqual(r.says, [1]);
  assert.equal(r.name, 0.5);
  assert.deepEqual(createSearchReader(model).read(' .').words, []);
});
declare function btoa(data: string): string;
