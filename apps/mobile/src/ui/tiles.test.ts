import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAD_W, TILE_GAP, tileLayout } from './tiles.ts';

// A phone's width less the screen's side padding (24 each).
const at = (phone: number, fontScale = 1) => tileLayout(phone - 48, fontScale);

test('a grid of tiles is two columns on a phone, the icon above the text where it would not fit beside it', () => {
  assert.deepEqual(at(360), { columns: 2, stacked: false });
  assert.deepEqual(at(412), { columns: 2, stacked: false });
  assert.deepEqual(at(320), { columns: 2, stacked: true });
  assert.deepEqual(at(320, 1.15), { columns: 1, stacked: false });
  assert.deepEqual(at(360, 1.3), { columns: 2, stacked: true });
  assert.deepEqual(at(360, 2), { columns: 1, stacked: false });
  assert.equal(at(800).columns > 2, true);
});

/** "Measurements" as Barlow Bold sets it at the tile's 15 points, measured. */
const WORD = 98.3;

test('no tile is ever narrower than its longest word', () => {
  for (let phone = 300; phone <= 900; phone += 3)
    for (const scale of [0.85, 1, 1.15, 1.3, 1.5, 2]) {
      const { columns, stacked } = at(phone, scale);
      const tile = (phone - 48 - TILE_GAP * (columns - 1)) / columns;
      assert.ok(tile - PAD_W - (stacked ? 0 : 28) >= WORD * Math.max(1, scale) || columns === 1, `${phone} at ${scale}: ${columns}`);
    }
});
