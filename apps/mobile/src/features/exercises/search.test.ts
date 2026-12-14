import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exerciseSchema, muscleGroupShares } from '@swole/shared';
import type { LibraryExercise } from './library';
import { exerciseLine } from './present';
import { NO_FILTERS, readQuery, sameNamed, searchExercises, words, type SearchContext } from './search';

const snapshot = JSON.parse(readFileSync(new URL('./catalog-snapshot.json', import.meta.url), 'utf8')) as { exercises: unknown[] };
const items: LibraryExercise[] = snapshot.exercises.map((d) => ({ ...exerciseSchema.parse(d), custom: false, deleted: false }));
const ctx: SearchContext = { favorites: new Set(), sessions: new Map() };
const top = (q: string, n = 5, c = ctx, f = NO_FILTERS) => searchExercises(items, q, f, c).slice(0, n);
const byId = (id: string) => items.find((e) => e.id === id)!;

test('words are lowercase and singular', () => {
  assert.deepEqual(words('Dumbbell Flyes, Rows & Presses'), ['dumbbell', 'flye', 'row', 'press']);
  assert.deepEqual(words('Calves'), ['calve']);
  assert.deepEqual(words('Sit ups, abs'), ['sit', 'up', 'ab']);
});

test('the query is read as intents plus leftover words', () => {
  const q = readQuery('db chest');
  assert.deepEqual(q.equipment, ['dumbbell']);
  assert.deepEqual(q.muscles, ['chest']);
  assert.deepEqual(q.words, []);
  const r = readQuery('incline bench');
  assert.equal(r.pattern, 'incline-press');
  assert.deepEqual(readQuery('lower back').muscles, ['lower-back']);
});

test('a name typed out comes first, and prefixes already find it', () => {
  assert.equal(top('barbell curl')[0]!.id, 'cat-barbell-curl');
  assert.equal(top('plank')[0]!.id, 'cat-plank');
  assert.ok(top('lat pull').some((e) => e.id === 'cat-lat-pulldown'));
  assert.ok(top('pulld').every((e) => /pulldown/i.test(e.name)));
});

test('intents keep only exercises that fit all of them', () => {
  const res = searchExercises(items, 'db chest', NO_FILTERS, ctx);
  assert.ok(res.length > 3);
  for (const e of res) {
    assert.ok(e.equipment.includes('dumbbell'), e.name);
    assert.ok((muscleGroupShares(e.muscles).get('chest') ?? 0) >= 0.2, e.name);
  }
  for (const e of top('hamstring', 10)) assert.ok((muscleGroupShares(e.muscles).get('hamstrings') ?? 0) >= 0.2, e.name);
});

test('gym words find movements that their names never say', () => {
  // "chest fly" finds the pec deck machine called Butterfly.
  assert.ok(searchExercises(items, 'chest fly', NO_FILTERS, ctx).some((e) => e.id === 'cat-butterfly'));
  for (const e of top('cable row', 4)) assert.ok(e.equipment.includes('cable') && e.movementPattern === 'horizontal-row', e.name);
});

test('hard filters apply with or without a query', () => {
  const f = { ...NO_FILTERS, equipment: ['kettlebell' as const] };
  const all = searchExercises(items, '', f, ctx);
  assert.ok(all.length > 5 && all.every((e) => e.equipment.includes('kettlebell')));
  const fav = searchExercises(items, '', { ...NO_FILTERS, favorites: true }, { ...ctx, favorites: new Set(['cat-plank']) });
  assert.deepEqual(fav.map((e) => e.id), ['cat-plank']);
  const mine = searchExercises([...items, { ...byId('cat-plank'), id: 'u1', name: 'My plank', custom: true }], '', { ...NO_FILTERS, mine: true }, ctx);
  assert.deepEqual(mine.map((e) => e.id), ['u1']);
});

test('favourites and history lift an exercise among equals', () => {
  const plain = top('curl', 30).map((e) => e.id);
  const pick = plain[20]!;
  const lifted = top('curl', 30, { favorites: new Set([pick]), sessions: new Map([[pick, 12]]) }).map((e) => e.id);
  assert.ok(lifted.indexOf(pick) < 20);
});

test('replacing an exercise puts the same movement first', () => {
  const res = top('', 10, { ...ctx, replacing: byId('cat-bench') });
  assert.ok(res.slice(0, 5).every((e) => e.movementPattern === 'horizontal-press'), res.map((e) => e.name).join(', '));
});

test('short plurals and spacing still find the name', () => {
  assert.equal(top('sit ups')[0]!.name, 'Sit-Up');
  assert.equal(top('pull ups')[0]!.name, 'Pullups');
  assert.equal(top('chin ups')[0]!.name, 'Chin-Up');
  assert.deepEqual(readQuery('abs').muscles, ['abs']);
  assert.deepEqual(readQuery('bis').muscles, ['biceps']);
  assert.ok(top('abs', 10).length === 10);
});

test('nonsense finds nothing', () => {
  assert.equal(searchExercises(items, 'zzqx', NO_FILTERS, ctx).length, 0);
});

test('gear named only in a phrase filters by it; the bare word stays a name', () => {
  assert.deepEqual(readQuery('trap bar deadlift').equipment, ['trap-bar']);
  assert.equal(top('trap bar deadlift')[0]!.id, 'cat-trap-bar-deadlift');
  assert.deepEqual(readQuery('pull up bar').equipment, ['pull-up-bar']);
  for (const e of searchExercises(items, 'pull up bar', NO_FILTERS, ctx)) assert.ok(e.equipment.includes('pull-up-bar'), e.name);
  // "bench" alone is the bench press, not a gear filter.
  assert.deepEqual(readQuery('bench').equipment, []);
});

test('rows name their real gear and the muscle that works most', () => {
  assert.deepEqual(byId('cat-pullups').equipment, ['pull-up-bar', 'belt']);
  assert.deepEqual(byId('cat-band-assisted-pull-up').equipment, ['bands', 'pull-up-bar']);
  assert.equal(exerciseLine(byId('cat-pullups-bodyweight')), 'Bodyweight · Lats');
  assert.equal(exerciseLine(byId('cat-pullups')), 'Pull-up bar · Lats');
  const other = items.filter((e) => e.equipment.includes('other')).map((e) => e.id);
  assert.ok(other.length <= 4, other.join(', '));
});

test('two-word searches keep to names that match in full', () => {
  const names = (q: string) => searchExercises(items, q, NO_FILTERS, ctx).map((e) => e.name);
  const spaced = names('pull ups');
  const joined = names('pullups');
  assert.ok(spaced.length <= 12, `"pull ups" found ${spaced.length}`);
  assert.equal(spaced[0], joined[0]);
  assert.deepEqual(names('sled push'), ['Sled Push']);
});

test('names that read the same are caught before a duplicate is made', () => {
  const hit = (n: string) => sameNamed(items, n).map((e) => e.name);
  assert.ok(hit('push sled').includes('Sled Push'));
  assert.ok(hit('pull ups').includes('Pullups'));
  assert.deepEqual(hit('Landmine wombat press'), []);
  const sled = items.find((e) => e.name === 'Sled Push')!;
  assert.deepEqual(sameNamed(items, 'Sled Push', sled.id).map((e) => e.name), []);
});
