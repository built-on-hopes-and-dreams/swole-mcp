/// <reference types="node" />
// The workout header's first row on a 360-wide phone, measured with the app's own font: back, the session
// clock, the timer button and End fit side by side with the clock whole, however long the session or the
// timer's text, and with large system text (the clock ran into the timer button, app build 9, Dec 23).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { volt } from '../../theme/volt';
import { CELL_H, FIXED_TEXT_MAX } from '../../ui/cellSize';
import { CLOCK_MIN_SCALE, HEADER_TEXT_MAX, timerButtonText } from './headerClock';

/** Advance widths from a TrueType file, per 1 px of font size. */
function font(file: string) {
  const b = readFileSync(createRequire(import.meta.url).resolve(file));
  const at = new Map(Array.from({ length: b.readUInt16BE(4) }, (_, i) => [b.toString('latin1', 12 + i * 16, 16 + i * 16), b.readUInt32BE(20 + i * 16)] as const));
  const em = b.readUInt16BE(at.get('head')! + 18);
  const metrics = b.readUInt16BE(at.get('hhea')! + 34);
  const cmap = at.get('cmap')!;
  const sub = Array.from({ length: b.readUInt16BE(cmap + 2) }, (_, i) => cmap + b.readUInt32BE(cmap + 8 + i * 8)).find((o) => b.readUInt16BE(o) === 4)!;
  const segs = b.readUInt16BE(sub + 6);
  const glyph = (c: number) => {
    for (let i = 0; i < segs; i += 2) {
      if (b.readUInt16BE(sub + 14 + i) < c) continue;
      const start = b.readUInt16BE(sub + 16 + segs + i);
      if (start > c) return 0;
      const delta = b.readUInt16BE(sub + 16 + segs * 2 + i);
      const o = sub + 16 + segs * 3 + i;
      const range = b.readUInt16BE(o);
      return range === 0 ? (c + delta) & 0xffff : (b.readUInt16BE(o + range + (c - start) * 2) + delta) & 0xffff;
    }
    return 0;
  };
  const advance = (c: string) => b.readUInt16BE(at.get('hmtx')! + Math.min(glyph(c.codePointAt(0)!), metrics - 1) * 4) / em;
  // Tabular figures: every digit as wide as the widest.
  const digit = Math.max(...'0123456789'.split('').map(advance));
  return (text: string, size: number, tracking = 0) => [...text].reduce((w, c) => w + (/\d/.test(c) ? digit : advance(c)) * size + tracking, 0);
}
const bold = font('@expo-google-fonts/barlow/700Bold/Barlow_700Bold.ttf');
const medium = font('@expo-google-fonts/barlow/500Medium/Barlow_500Medium.ttf');

const { space, effects, type } = volt;
const GAP = 8; // ROW_GAP
const DOT = space.xs + space.sm;

/** What the row leaves the clock's text (px). */
function room(screen: number, timer: string, scale: number) {
  const inset = space.xs + effects.stroke + space.sm; // cardContentInset
  const s = Math.min(scale, FIXED_TEXT_MAX);
  // WorkoutTimer: ring, padding, glyph, gap, text. GhostButton: border, padding, caps.
  const timerW = 8 + 20 + 16 + 6 + medium(timer, 13 * Math.min(scale, HEADER_TEXT_MAX));
  const end = 2 * effects.stroke + 2 * space.md + bold('END', type.caps.size * s, type.caps.tracking);
  return screen - inset - space.md - CELL_H - 3 * GAP - DOT - timerW - end;
}

for (const scale of [1, 1.15, 1.3, 2])
  for (const timer of ['Timer', 'Done', timerButtonText('Rest ', '1:30'), timerButtonText('Rest ', '59:59'), timerButtonText('Rest ', '1:59:59'), timerButtonText('', '59:59.009'), timerButtonText('', '1:02:03.009')])
    test(`the session clock fits beside "${timer}" with text at ${scale}x`, () => {
      for (const clock of ['9:17', '59:59', '1:09:17', '10:09:17']) {
        const full = bold(clock, type.stat * Math.min(scale, HEADER_TEXT_MAX));
        const share = room(360, timer, scale) / full;
        assert.ok(share >= CLOCK_MIN_SCALE, `${clock} would need ${share.toFixed(2)} of its size`);
      }
    });

test('an hour or more leaves out what the timer sheet shows', () => {
  assert.equal(timerButtonText('Rest ', '1:30'), 'Rest 1:30');
  assert.equal(timerButtonText('Rest ', '1:59:59'), '1:59:59');
  assert.equal(timerButtonText('', '0:07.042'), '0:07.042');
  assert.equal(timerButtonText('', '1:02:03.009'), '1:02:03');
});

test('the usual header shows the clock at its full size', () => {
  for (const clock of ['9:17', '59:59', '1:09:17']) assert.ok(room(360, 'Timer', 1) >= bold(clock, type.stat), clock);
  assert.ok(type.stat * type.boldLeading * HEADER_TEXT_MAX <= 38, "its line fits the row's height");
});
