import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ExerciseSummary } from '@swole/shared';
import type { LibraryExercise } from '../exercises/library';
import { shelfExercises } from './picks';

const ex = (id: string, over: Partial<LibraryExercise> = {}) => ({ id, name: id, custom: false, deleted: false, changedAt: null, ...over }) as LibraryExercise;
const stat = (lastAt: string, sessions = 1) => ({ sessions, lastAt }) as ExerciseSummary;

test('shelf: most recently trained or saved first, then untrained favourites, then the rest, each once', () => {
  const all = [ex('a'), ex('b'), ex('c'), ex('d', { custom: true, changedAt: '2026-12-07' }), ex('e'), ex('f', { deleted: true, custom: true, changedAt: '2026-12-11' }), ex('g')];
  const stats = new Map([
    ['b', stat('2026-12-01')],
    ['c', stat('2026-12-10')],
    ['e', stat('2026-12-05')],
  ]);
  const got = shelfExercises(all, new Set(['e', 'a']), stats, 10).map((e) => e.id);
  assert.deepEqual(got, ['c', 'd', 'e', 'b', 'a', 'g']);
});

test('shelf: an exercise an agent just made comes first however many favourites there are', () => {
  const favs = Array.from({ length: 20 }, (_, i) => ex(`fav${i}`));
  const all = [...favs, ex('new', { custom: true, changedAt: '2026-12-17T10:00:00Z' })];
  const got = shelfExercises(all, new Set(favs.map((f) => f.id)), new Map(), 12);
  assert.equal(got[0]!.id, 'new');
  assert.equal(got.length, 12);
});
