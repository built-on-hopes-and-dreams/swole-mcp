import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exerciseSchema } from '@swole/shared';
import type { LibraryExercise } from './library';
import { GOLDEN_CASES, runGolden } from './golden';

const snapshot = JSON.parse(readFileSync(new URL('./catalog-snapshot.json', import.meta.url), 'utf8')) as { exercises: unknown[] };
const items: LibraryExercise[] = snapshot.exercises.map((d) => ({ ...exerciseSchema.parse(d), custom: false, deleted: false, changedAt: null }));

// A one-hot vector per exercise id; a query "means" the exercises it should find.
const ids = items.map((e) => e.id);
const hot = (on: readonly string[]) => ids.map((id) => (on.includes(id) ? 1 : 0));

test('every golden exercise is in the catalogue', () => {
  for (const c of GOLDEN_CASES) for (const id of [c.first, ...(c.topSet ?? [])].filter(Boolean)) assert.ok(ids.includes(id!), `${c.query}: ${id}`);
});

test('a model whose query vectors point at the right exercises passes; one pointing elsewhere fails', () => {
  const rows = Object.fromEntries(ids.map((id) => [id, hot([id])]));
  const right = Object.fromEntries(GOLDEN_CASES.map((c) => [c.query, hot(c.first ? [c.first] : c.topSet!)]));
  const good = runGolden(items, { rows, queries: right });
  assert.deepEqual(good.filter((r) => !r.pass), []);
  const wrong = Object.fromEntries(GOLDEN_CASES.map((c) => [c.query, hot(['cat-plank'])]));
  const bad = runGolden(items, { rows, queries: wrong });
  assert.ok(bad.filter((r) => r.pass).length < good.filter((r) => r.pass).length);
  assert.throws(() => runGolden(items, { rows, queries: {} }), /no vector/);
});
