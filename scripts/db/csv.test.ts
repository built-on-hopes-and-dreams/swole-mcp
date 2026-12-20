import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NUTRIENT_REFERENCES } from '../../packages/shared/src/db/references.gen.ts';
import { parseCsv } from './csv.ts';

test('CSV: quoted fields keep their commas, doubled quotes and line breaks, and lose their quotes', () => {
  const text = 'a,b,c\r\n# a comment, with commas\n\n1,"NASEM 2019, Table 3",x\n2,"say ""hi""","two\nlines"\n3,,""\n';
  assert.deepEqual(parseCsv(text), [
    ['a', 'b', 'c'],
    ['1', 'NASEM 2019, Table 3', 'x'],
    ['2', 'say "hi"', 'two\nlines'],
    ['3', '', ''],
  ]);
  assert.deepEqual(parseCsv('x,y'), [['x', 'y']]);
  assert.throws(() => parseCsv('1,"open\n'), /unterminated/);
  assert.throws(() => parseCsv('1,"a"b\n'), /after a closing quote/);
  assert.throws(() => parseCsv('1,a"b\n'), /inside an unquoted field/);
});

test('reference values carry their sources without CSV quoting', () => {
  const quoted = NUTRIENT_REFERENCES.filter((r) => /^"|"$/.test(r.source));
  assert.deepEqual(quoted.map((r) => `${r.set} ${r.nutrientId} ${r.source}`), []);
  assert.ok(NUTRIENT_REFERENCES.some((r) => r.set === 'us_dri' && r.source.includes(',')), 'a source with a comma is read whole');
});
