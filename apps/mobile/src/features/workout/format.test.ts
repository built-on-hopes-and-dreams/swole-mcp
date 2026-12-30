/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { resolveUnits } from '@swole/shared';
import { formatRest, formatRestClock, setsLine } from './format';

test('a rest reads as minutes and seconds, an hour as 60:00', () => {
  assert.equal(formatRest(null), 'Off');
  assert.equal(formatRest(0), 'Off');
  assert.equal(formatRest(90), '1:30');
  assert.equal(formatRest(900), '15:00');
  assert.equal(formatRest(3600), '60:00');
});

test('an hour-long rest counts down without switching to hours', () => {
  assert.equal(formatRestClock(3600), '60:00');
  assert.equal(formatRestClock(3599.7), '60:00');
  assert.equal(formatRestClock(3599.4), '59:59');
  assert.equal(formatRestClock(0.2), '0:00');
  assert.equal(formatRestClock(-3), '0:00');
});

test('what an exercise asks for, in one line: one value, or from the least to the most, without its warm-ups', () => {
  const units = resolveUnits({ system: 'metric', custom: {} });
  const set = (load: number, reps: number, type: 'main' | 'warmup' = 'main') => ({ id: `${load}`, type, values: { load, reps }, restSec: null, note: '', doneAt: null, templateSetId: null, turn: null });
  const line = (sets: ReturnType<typeof set>[]) => setsLine({ metrics: ['load', 'reps'], display: {}, sets }, units);
  assert.equal(line([set(20, 15, 'warmup'), set(60, 8), set(60, 8)]), '60 kg × 8 reps');
  assert.equal(line([set(40, 12), set(60, 8)]), '40–60 kg × 8–12 reps');
  assert.equal(line([set(20, 15, 'warmup')]), '20 kg × 15 reps');
  assert.equal(line([]), '');
});

test('a workout with exercises starts in one place, after it was looked at (ADR 0098)', () => {
  const src = join(import.meta.dirname, '../..');
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
  const starts = files(src).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.') && /actions\.start\([^)]/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(starts.map((f) => f.slice(src.length + 1)), ['app/(app)/(main)/workout/template/[id].tsx']);
});
