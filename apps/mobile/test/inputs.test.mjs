// What a field takes is what makes sense in it (app build 9, Dec 23: "abcd" as the time you fell asleep, on a
// letters keyboard). Clock times and near days are picked, never typed (ADR 0063), and a number field asks
// for a keyboard Android has.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const SRC = join(import.meta.dirname, '../src');
const files = readdirSync(SRC, { recursive: true })
  .map((f) => String(f).replaceAll('\\', '/'))
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
  .map((path) => ({ path, text: readFileSync(join(SRC, path), 'utf8') }));
const having = (re) => files.filter((f) => re.test(f.text)).map((f) => f.path).sort();

test('no field is typed on a keyboard Android does not have', () => {
  // React Native: iOS only; Android shows letters. NumberCell's is its iOS field (Android has the app's own pad).
  assert.deepEqual(having(/['"](numbers-and-punctuation|ascii-capable(-number-pad)?|name-phone-pad|twitter|web-search)['"]/), ['ui/NumberCell.tsx']);
});

test('no clock time is typed', () => {
  assert.deepEqual(having(/<(Field|TextInput)\b[^>]*placeholder="\d{1,2}:\d\d"/s), []);
  assert.deepEqual(having(/\bHH:MM\b.*(typed|onChangeText)/), []);
});

test('only a date of birth is typed as a date', () => {
  assert.deepEqual(having(/<DateField\b/), ['features/profile/forms.tsx']);
});

test("every time on screen follows the phone's clock setting", () => {
  assert.deepEqual(having(/toLocaleTimeString|hour12|timeStyle/), []);
  // An instant's "HH:MM" is cut out in one place (lifestyle/time clockOf), and shown through lib/clock.
  assert.deepEqual(having(/slice\(11, ?16\)/), ['features/lifestyle/time.ts']);
});
