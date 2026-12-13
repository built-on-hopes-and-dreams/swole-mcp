/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKeypadController, type FieldSpec } from './controller';

function setup(clock = { t: 0 }) {
  const c = createKeypadController(() => clock.t);
  const typed: [string, string][] = [];
  const left: [string, string, boolean][] = [];
  const renders = new Map<string, number>();
  let padRenders = 0;
  c.subscribePad(() => padRenders++);
  const field = (id: string, text = '', extra: Partial<FieldSpec> = {}) => {
    c.register(id, { label: id, extra: 'dot', step: 2.5, locked: false, onType: (v) => typed.push([id, v]), onLeave: (v, closing) => left.push([id, v, closing]), ...extra }, text);
    renders.set(id, 0);
    c.subscribeField(id, () => renders.set(id, renders.get(id)! + 1));
  };
  const keys = (...ks: Parameters<typeof c.press>[0][]) => ks.forEach((k) => c.press(k));
  const text = (id: string) => c.snapshot(id)!.text;
  const resetCounts = () => {
    for (const k of renders.keys()) renders.set(k, 0);
    padRenders = 0;
  };
  return { c, field, keys, text, typed, left, renders, pad: () => padRenders, resetCounts, clock };
}

test("the user's sequence: A 5 0, tap B, 6 lands in B", () => {
  const { c, field, keys, text } = setup();
  field('A');
  field('B');
  c.activate('A');
  keys('5', '0');
  c.activate('B'); // the tap on B, before native focus moves
  keys('6');
  assert.equal(text('A'), '50');
  assert.equal(text('B'), '6');
});

test('native events arriving late (A blur, B focus after the key) change nothing', () => {
  const { c, field, keys, text } = setup();
  field('A');
  field('B');
  c.activate('A');
  keys('5', '0');
  c.activate('B');
  keys('6');
  c.deactivate('A'); // late blur of A
  c.activate('B'); // late focus of B
  keys('2');
  assert.equal(c.active(), 'B');
  assert.equal(text('A'), '50');
  assert.equal(text('B'), '62');
});

test('a key never needs a re-render to reach the newly active field', () => {
  // The old pad handed each key the field captured when the pad last rendered. Here nothing
  // renders between activate and press: the key must still go to B.
  const { c, field, keys, text } = setup();
  field('A', '40');
  field('B', '8');
  c.activate('A');
  c.activate('B');
  keys('1', '2');
  assert.equal(text('A'), '40');
  assert.equal(text('B'), '12'); // select-all on activate: first key replaces
});

test('rapid typing: every key lands, in order, with stale native selections ignored', () => {
  const { c, field, keys, text, clock } = setup();
  field('A');
  c.activate('A');
  const seq = ['1', '0', '2', '5', 'extra', '5'] as const;
  for (const k of seq) {
    keys(k);
    clock.t += 30; // 30 ms per key
    c.nativeSelection('A', { start: 1, end: 1 }); // native reporting an older caret
  }
  assert.equal(text('A'), '1025.5');
});

test('a user selection after things settle is respected (select part, type over)', () => {
  const { c, field, keys, text, clock } = setup();
  field('A', '102.5');
  c.activate('A');
  clock.t += 1000;
  c.nativeSelection('A', { start: 0, end: 3 }); // user selects "102"
  keys('9', '0');
  assert.equal(text('A'), '90.5');
});

test('a key re-renders only the field it edits; a focus change only the two fields and the pad', () => {
  const { c, field, keys, renders, pad, resetCounts } = setup();
  for (let i = 0; i < 18; i++) field(`f${i}`);
  c.activate('f0');
  resetCounts();
  keys('5');
  assert.deepEqual([...renders].filter(([, n]) => n > 0), [['f0', 1]]);
  assert.equal(pad(), 0);
  resetCounts();
  c.activate('f7');
  assert.deepEqual([...renders].filter(([, n]) => n > 0).sort(), [['f0', 1], ['f7', 1]]);
  assert.equal(pad(), 1);
});

test('typing reports each edit; leaving reports once, and whether the pad closed', () => {
  const { c, field, keys, typed, left } = setup();
  field('A');
  field('B');
  c.activate('A');
  keys('5', '0');
  c.activate('B');
  keys('6');
  c.deactivate('B');
  assert.deepEqual(typed, [['A', '5'], ['A', '50'], ['B', '6']]);
  assert.deepEqual(left, [['A', '50', false], ['B', '6', true]]);
});

test('a field removed while active reports its text and closes the pad', () => {
  const { c, field, keys, left } = setup();
  field('A');
  c.activate('A');
  keys('7');
  c.unregister('A');
  assert.equal(c.active(), null);
  assert.deepEqual(left, [['A', '7', true]]);
});

test('locked fields take no focus and no keys', () => {
  const { c, field, keys, text } = setup();
  field('A', '5', { locked: true });
  c.activate('A');
  keys('9');
  assert.equal(c.active(), null);
  assert.equal(text('A'), '5');
});

test('next/previous follow order and skip locked fields; next on the last closes', () => {
  const { c, field } = setup();
  field('kg1', '', { order: 10 });
  field('reps1', '', { order: 11, locked: true });
  field('kg2', '', { order: 20 });
  c.activate('kg1');
  assert.equal(c.move(1), true);
  assert.equal(c.active(), 'kg2');
  c.move(-1);
  assert.equal(c.active(), 'kg1');
  c.activate('kg2');
  c.move(1);
  assert.equal(c.active(), null);
});

test('the extra key and step keys use the active field at press time', () => {
  const { c, field, keys, text } = setup();
  field('kg', '80', { extra: 'dot', step: 2.5 });
  field('height', '5', { extra: 'sep', step: 0 });
  c.activate('kg');
  keys('up');
  assert.equal(text('kg'), '82.5');
  c.activate('height');
  c.nativeSelection('height', { start: 1, end: 1 });
  keys('down'); // no step on this field: ignored
  assert.equal(text('height'), '5');
});
