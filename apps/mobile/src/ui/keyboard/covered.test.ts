// The numbers that keep a field above the keyboard, on the phone the bug was seen on: 360 x 780 dp, a
// 48 dp navigation bar and a keyboard of about 340 dp with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldClearance, sheetRoom } from './clearance';

const WINDOW = 780;
const KEYBOARD = 340;
/** How far KeyboardAwareScrollView scrolls a field whose bottom is at `point` (its own rule). */
const scrolls = (point: number, offset: number) => (WINDOW - KEYBOARD - point <= offset ? KEYBOARD - (WINDOW - point) + offset : 0);

test('Height on the Body step ends above the footer that rides on the keyboard', () => {
  const field = 345; // its bottom, before the keyboard opened
  const footer = 92; // what of it stands on the keyboard
  const bottom = field - scrolls(field, fieldClearance({ air: 24, footer }));
  assert.ok(bottom + 24 <= WINDOW - KEYBOARD - footer, `${bottom}`);
});

test('a field in a sheet: the rise and the scroll together clear the keyboard, with no more than the air between', () => {
  for (const sheet of [300, 546, 640, 740]) {
    const rises = sheetRoom(WINDOW, 40, sheet);
    for (let point = WINDOW - sheet + 60; point <= WINDOW - 72; point += 20) {
      const bottom = point - Math.min(rises, KEYBOARD) - scrolls(point, fieldClearance({ air: 24, rises }));
      assert.ok(bottom + 24 <= WINDOW - KEYBOARD, `sheet ${sheet}, field at ${point}: ends at ${bottom}`);
    }
  }
});

test('a sheet never rises past the top', () => {
  assert.equal(sheetRoom(780, 40, 546), 194);
  assert.equal(sheetRoom(780, 40, 760), 0);
});
