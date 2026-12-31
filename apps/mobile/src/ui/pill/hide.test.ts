import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMES_PX, GOES_PX, scrolled, type PillScroll } from './hide';

const END = 2000;
/** The pill after the page went through these places. */
const after = (ys: number[], end = END, from: PillScroll = { hidden: false, turn: 0 }) => ys.reduce((s, y) => scrolled(s, y, end), from);
const line = (from: number, to: number, step = 3) => Array.from({ length: Math.floor(Math.abs(to - from) / step) + 1 }, (_, i) => from + Math.sign(to - from) * i * step);

test('down the page it goes, up the page it comes back, wherever the page is', () => {
  const down = after(line(0, 600));
  assert.equal(down.hidden, true);
  assert.equal(after(line(600, 600 - COMES_PX - 3), END, down).hidden, false);
});

test('a finger that rests or trembles changes nothing', () => {
  const tremble = [300, 304, 299, 305, 301, 306, 300, 303];
  assert.equal(after(tremble, END, { hidden: false, turn: 300 }).hidden, false);
  assert.equal(after(tremble, END, { hidden: true, turn: 303 }).hidden, true);
  let flips = 0;
  let s: PillScroll = { hidden: false, turn: 0 };
  for (const y of line(0, 900, 1).map((v, i) => v + (i % 2 ? 4 : -4))) {
    const n = scrolled(s, y, END);
    if (n.hidden !== s.hidden) flips++;
    s = n;
  }
  assert.equal(flips, 1, 'an uneven drag down hides it once');
});

test('at the top it always shows, also pulled past it', () => {
  assert.equal(after([...line(0, 500), 4]).hidden, false);
  assert.equal(after([-80, -40, 0]).hidden, false);
  assert.equal(after([...line(0, GOES_PX + 9)]).hidden, true);
});

test('a bounce at the end is no way up', () => {
  const down = after(line(0, END));
  assert.equal(after([END + 60, END + 90, END + 30, END], END, down).hidden, true);
});

test('a page that can hardly scroll keeps it', () => {
  assert.equal(after(line(0, 60), 60).hidden, false);
  // Got short while it was away (a group folded shut).
  assert.equal(after([40], 40, { hidden: true, turn: 900 }).hidden, false);
});
