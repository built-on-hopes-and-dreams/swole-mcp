// What lies in a card's corner shares the corner's center (ADR 0074, ui/nest).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { volt as t } from '../theme/volt';
import { controlHeight, controlRadius, inner, rowHeight, tuck, tuckEnd } from './nest';

test('a control in a corner: its radius and the gap around it make the card’s radius, and it is a full pill', () => {
  assert.equal(controlRadius(t) + t.space.nest, t.radius.lg);
  assert.equal(controlHeight(t), 2 * controlRadius(t));
  assert.equal(rowHeight(t), controlHeight(t) + 2 * t.space.nest);
  assert.equal(t.space.md + tuck(t), t.space.nest);
});

test('a pill of any height at a row’s end has its center on the corner’s', () => {
  for (const h of [32, 36, 44]) assert.equal(t.space.md + tuckEnd(t, h) + h / 2, t.radius.lg);
});

test('a picture inside a card’s padding, and nothing below zero', () => {
  assert.equal(t.radius.md, inner(t.radius.lg, t.space.md));
  assert.equal(inner(4, 10), 0);
});
