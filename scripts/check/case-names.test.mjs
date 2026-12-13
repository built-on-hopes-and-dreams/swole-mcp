import assert from 'node:assert/strict';
import { test } from 'node:test';
import { caseClashes } from './case-names.mjs';

test('catches files whose import names differ only by case', () => {
  assert.deepEqual(caseClashes(['src/ui/keypad/Keypad.tsx', 'src/ui/keypad/keypad.ts']), [['src/ui/keypad/Keypad.tsx', 'src/ui/keypad/keypad.ts']]);
});

test('catches same names and folders that differ only by case', () => {
  assert.equal(caseClashes(['a/README.md', 'a/readme.md']).length, 1);
  assert.equal(caseClashes(['src/Ui/x.ts', 'src/ui/y.ts']).length, 1);
});

test('allows different extensions of the same name and unrelated names', () => {
  assert.deepEqual(caseClashes(['a/index.ts', 'a/index.tsx', 'a/fields.ts', 'a/fields.test.ts', 'a/Keypad.tsx', 'a/keypadState.ts']), []);
});
