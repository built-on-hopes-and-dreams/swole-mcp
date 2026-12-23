/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draggedOffset, settledPage } from './settle';

const at = (page: number, dragged: number, velocity = 0) => settledPage({ at: page, count: 3, dragged, velocity, width: 300 });

test('a drag past a third, or a flick, turns one page; less stays', () => {
  assert.equal(at(0, -120), 1);
  assert.equal(at(0, -90), 0);
  assert.equal(at(0, -30, -900), 1);
  assert.equal(at(2, 120), 1);
  assert.equal(at(1, -120, 900), 0, 'a flick back wins over how far it was dragged');
});

test('never past either end, and the strip resists there', () => {
  assert.equal(at(0, 200, 900), 0);
  assert.equal(at(2, -200, -900), 2);
  assert.equal(draggedOffset({ at: 0, count: 3, dragged: 100, width: 300 }), 25);
  assert.equal(draggedOffset({ at: 1, count: 3, dragged: -100, width: 300 }), -400);
  assert.equal(draggedOffset({ at: 2, count: 3, dragged: -100, width: 300 }), -625);
});
