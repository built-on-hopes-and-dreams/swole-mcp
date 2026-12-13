/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyKey, sanitizeCell, type Selection } from './applyKey';

const sel = (start: number, end = start): Selection => ({ start, end });
const key = (text: string, s: Selection, k: Parameters<typeof applyKey>[2], step = 2.5, decimal = true) => applyKey(text, s, k, step, decimal);

test('typing over a full selection replaces it (focus selects all)', () => {
  assert.deepEqual(key('100', sel(0, 3), '8'), { text: '8', selection: sel(1) });
});

test('typing over a partial selection replaces only that part', () => {
  assert.deepEqual(key('102.5', sel(1, 3), '7'), { text: '17.5', selection: sel(2) });
});

test('typing at the caret inserts there', () => {
  assert.deepEqual(key('15', sel(1), '0'), { text: '105', selection: sel(2) });
});

test('backspace deletes the selection, or the character before the caret', () => {
  assert.deepEqual(key('102.5', sel(0, 3), 'back'), { text: '.5', selection: sel(0) });
  assert.deepEqual(key('105', sel(2), 'back'), { text: '15', selection: sel(1) });
  assert.deepEqual(key('105', sel(0), 'back'), { text: '105', selection: sel(0) });
});

test('clear empties the field', () => {
  assert.deepEqual(key('105', sel(1), 'clear'), { text: '', selection: sel(0) });
});

test('decimal point: once per value, 0. when first, none for integer fields', () => {
  assert.deepEqual(key('', sel(0), 'dot'), { text: '0.', selection: sel(2) });
  assert.deepEqual(key('2.5', sel(3), 'dot').text, '2.5');
  assert.deepEqual(key('2.5', sel(0, 3), 'dot'), { text: '0.', selection: sel(2) }); // the old dot is selected away
  assert.equal(key('12', sel(2), 'dot', 1, false).text, '12');
});

test('no leading zero', () => {
  assert.deepEqual(key('0', sel(1), '5'), { text: '5', selection: sel(1) });
});

test('part separator: never leading or doubled', () => {
  assert.equal(key('', sel(0), 'sep').text, '');
  assert.deepEqual(key('5', sel(1), 'sep'), { text: '5 ', selection: sel(2) });
  assert.equal(key('5 ', sel(2), 'sep').text, '5 ');
});

test('steps use the whole value and put the caret at the end', () => {
  assert.deepEqual(key('100', sel(0, 1), 'up'), { text: '102.5', selection: sel(5) });
  assert.equal(key('1', sel(1), 'down').text, '0');
});

test('length cap keeps the text and selection unchanged', () => {
  assert.deepEqual(key('1234567', sel(7), '8'), { text: '1234567', selection: sel(7) });
  assert.equal(key('1234567', sel(0, 7), '8').text, '8');
});

test('pasted or hardware-typed text keeps only what the pad could type', () => {
  assert.equal(sanitizeCell('1,5kg\n', 'dot'), '1.5');
  assert.equal(sanitizeCell('1.2.3', 'dot'), '1.23');
  assert.equal(sanitizeCell(' 5  11', 'sep'), '5 11');
  assert.equal(sanitizeCell('12.5', null), '125');
});
