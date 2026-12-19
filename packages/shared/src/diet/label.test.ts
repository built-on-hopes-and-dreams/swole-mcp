import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KCAL } from '../lifestyle-constants.ts';
import { parseLabel } from './label.ts';
import { LABEL_FIXTURES } from './label-fixtures.ts';

for (const f of LABEL_FIXTURES)
  test(`label: ${f.name}`, () => {
    const d = parseLabel(f.text);
    assert.deepEqual(d.basis, f.expect.basis);
    const { basis: _, kcal, ...rest } = f.expect;
    if (kcal != null) assert.ok(Math.abs(d.values.energy_j! / KCAL - kcal) < 0.01, `energy ${d.values.energy_j! / KCAL} ≠ ${kcal}`);
    for (const [k, v] of Object.entries(rest)) assert.ok(Math.abs((d.values as Record<string, number>)[k]! - v) < 1e-6, `${k}: ${(d.values as Record<string, number>)[k]} ≠ ${v}`);
    for (const k of Object.keys(rest)) assert.ok(d.read.includes(k as never), `${k} marked read`);
  });
