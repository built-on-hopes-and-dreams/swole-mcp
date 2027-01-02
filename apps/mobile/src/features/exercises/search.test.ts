import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exerciseSchema, muscleGroupShares, textWords } from '@swole/shared';
import type { LibraryExercise } from './library';
import { exerciseLine } from './present';
import { COMPLEMENTARY_MUSCLES, NO_FILTERS, NO_SESSION, allExercises, emptyBox, firstOf, librarySearches, narrow, narrowings, sameNamed, searchExercises, sessionContext, titlesOf, type SearchContext } from './search';

const snapshot = JSON.parse(readFileSync(new URL('./catalog-snapshot.json', import.meta.url), 'utf8')) as { exercises: unknown[] };
const items: LibraryExercise[] = snapshot.exercises.map((d) => ({ ...exerciseSchema.parse(d), custom: false, deleted: false, changedAt: null }));
const ctx: SearchContext = { mode: 'browse', favorites: new Set(), sessions: new Map(), lastDone: new Map(), session: NO_SESSION, now: Date.parse('2026-12-14T12:00:00Z') };
const find = (q: string, c = ctx, f = NO_FILTERS, list = items) => searchExercises(list, q, f, c);
const byId = (id: string) => items.find((e) => e.id === id)!;

test('"incline dumbbell press", the search that was reported: that exercise first, ones like it after, and no tail', () => {
  for (const q of ['incline dumbbell press', 'Incline Dumbbell Press ', 'press incline dumbbell', 'incline db press', 'inclien dumbel press']) {
    const found = find(q);
    assert.equal(found[0]!.name, 'Incline Dumbbell Press', q);
    assert.ok(found.length <= 12, `${q}: ${found.length}`);
    for (const e of found) assert.ok(titlesOf(e).some((n) => /incline|dumbbell.*press/i.test(n)), `${q}: ${e.name}`);
  }
});

test('every exercise is first for its own name, in any word order', () => {
  const same = (a: string, b: string) => [...textWords(a)].sort().join() === [...textWords(b)].sort().join();
  for (const e of items) assert.ok(same(find(e.name)[0]!.name, e.name), `${e.name}: ${find(e.name)[0]!.name}`);
  for (const e of items.filter((_, i) => i % 4 === 0)) assert.ok(same(find(textWords(e.name).reverse().join(' '))[0]!.name, e.name), `${e.name}, turned round`);
});

test('it answers from the first letters on, and what has all that was typed is never left out', () => {
  const typed = 'lat pulldown';
  for (let n = 1; n <= typed.length; n++) assert.ok(find(typed.slice(0, n)).length > 0, typed.slice(0, n));
  assert.ok(find('lat pull').some((e) => e.id === 'cat-lat-pulldown'));
  const squats = new Set(find('squat').map((e) => e.id));
  for (const e of items) if (/\bsquat\b/i.test(e.name)) assert.ok(squats.has(e.id), e.name);
  assert.equal(find('zzqx').length, 0);
  assert.equal(find(' ,. ').length, 0);
});

test('your own exercise, which nobody wrote searches for, goes by the words the library taught', () => {
  const mine: LibraryExercise = { ...byId('cat-plank'), id: 'u1', name: 'Garage Dumbbell Zottman', aliases: [], custom: true };
  const list = [...items, mine];
  for (const q of ['garage dumbbell zottman', 'garage db zottman', 'zottman garage', 'garage dumbel zotman', 'garage']) assert.equal(find(q, ctx, NO_FILTERS, list)[0]!.id, 'u1', q);
  // Renamed since its searches were written: they no longer speak for it.
  const renamed = { ...byId('cat-plank'), name: 'Wall sit' };
  assert.deepEqual(titlesOf(renamed)[0], 'Wall sit');
  assert.ok(!titlesOf(renamed).some((n) => librarySearches().rows['cat-plank']!.names.includes(n)));
});

test('what you do or starred comes first among equals, never before a better answer', () => {
  const two = ['one', 'twin'].map((id) => ({ ...byId('cat-bench'), id }));
  const c = { ...ctx, favorites: new Set(['twin']) };
  assert.equal(searchExercises(two, 'barbell bench press medium grip', NO_FILTERS, c)[0]!.id, 'twin');
  assert.equal(find('incline dumbbell press', { ...ctx, favorites: new Set(['cat-incline-dumbbell-flyes']) })[0]!.id, 'cat-incline-db');
});

test('muscles, gear and split days ask for what is that, the common ones first', () => {
  const has = (e: LibraryExercise, g: string) => (muscleGroupShares(e.muscles).get(g as never) ?? 0) >= 0.2;
  for (const e of find('db chest')) assert.ok((e.equipment.includes('dumbbell') && has(e, 'chest')) || titlesOf(e).some((n) => /\b(db|dumbbell)\b/i.test(n) && /\bchest\b/i.test(n)), e.name);
  for (const e of find('back').slice(0, 10)) assert.ok(['lats', 'upper-back', 'lower-back', 'traps'].some((g) => has(e, g)), e.name);
  assert.ok(find('leg day').slice(0, 12).some((e) => e.movementPattern === 'squat'), find('leg day').slice(0, 12).map((e) => e.name).join());
  // A word lifts are called by finds those lifts.
  for (const e of find('row').slice(0, 5)) assert.match(titlesOf(e).join(), /row/i);
});

test('nothing with the typed word in its name is missing, whatever else the word means', () => {
  for (const w of ['rope', 'step', 'box', 'power', 'push', 'roller', 'trap', 'arm', 'back', 'cable', 'chains']) {
    const got = new Set(find(w).map((e) => e.id));
    const named = items.filter((e) => textWords(e.name).some((x) => x.startsWith(w)));
    assert.deepEqual(named.filter((e) => !got.has(e.id)).map((e) => e.name), [], w);
  }
  const mine = { ...byId('cat-squat'), id: 'mine', name: 'Chest burner', aliases: [], custom: true };
  assert.equal(searchExercises([...items, mine], 'chest', NO_FILTERS, ctx)[0]!.id, 'mine');
});

test('a filter leaves only what answers: nothing far off stands in for it', () => {
  const own = ['Garage sled drag', 'Morning mobility flow', 'Wrist roller'].map((name, i): LibraryExercise => ({ ...byId('cat-plank'), id: `own${i}`, name, aliases: [], custom: true }));
  assert.deepEqual(find('bench press', ctx, { ...NO_FILTERS, mine: true }, [...items, ...own]), []);
  assert.deepEqual(find('bench press', { ...ctx, favorites: new Set(['cat-3-4-sit-up']) }, { ...NO_FILTERS, favorites: true }), []);
  assert.deepEqual(find('squat', ctx, { ...NO_FILTERS, muscles: ['neck'] }), []);
});

test('hip flexors and neck are asked for as every muscle is', () => {
  const has = (e: LibraryExercise, g: string) => (muscleGroupShares(e.muscles).get(g as never) ?? 0) > 0;
  for (const q of ['hip flexors', 'psoas stretch', 'tight hip flexors']) for (const e of find(q).slice(0, 5)) assert.ok(has(e, 'hip-flexors'), `${q}: ${e.name}`);
  for (const q of ['neck', 'neck workout', 'gardan', 'thicker neck']) for (const e of find(q).slice(0, 5)) assert.ok(has(e, 'neck'), `${q}: ${e.name}`);
});

test('a broad ask opens with the staples, also in a whole sentence', () => {
  const ids = (q: string) => find(q).slice(0, 5).map((e) => e.id);
  // What a coach names for it, more than the many that only train it.
  const staples = (JSON.parse(readFileSync(new URL('../../../../../data/search/exercises/staples.json', import.meta.url), 'utf8')) as { q: string; ok: string[]; fine: string[] }[]).find((x) => x.q === 'chest')!;
  for (const q of ['chest', 'best chest exercises']) assert.ok(ids(q).filter((id) => staples.ok.includes(id) || staples.fine.includes(id)).length >= 4, `${q}: ${ids(q)}`);
  // A day of several muscles opens with several of them.
  for (const [q, groups] of [['leg day', ['quads', 'hamstrings']], ['chest and triceps', ['chest', 'triceps']], ['legs and shoulders', ['quads', 'shoulders']]] as const)
    for (const g of groups) assert.ok(ids(q).some((id) => (muscleGroupShares(byId(id).muscles).get(g) ?? 0) >= 0.4), `${q}: ${ids(q)}`);
  assert.ok(find('back and biceps').some((e) => (muscleGroupShares(e.muscles).get('lats') ?? 0) >= 0.3));
  for (const e of find('back')) assert.ok(['lats', 'upper-back', 'lower-back', 'traps'].some((g) => (muscleGroupShares(e.muscles).get(g as never) ?? 0) > 0) || /back/i.test(titlesOf(e).join()), e.name);
});

test('two muscles ask for either, and only words that add nothing ask for everything', () => {
  const both = find('chest and triceps');
  assert.ok(both.some((e) => e.id === 'cat-bench') && both.some((e) => /triceps/i.test(e.name)), both.slice(0, 5).map((e) => e.name).join());
  assert.equal(find('my workout').length, items.length);
  for (const q of ['hello', 'zzqx', 'chicken tikka']) assert.ok(find(q).length < 12, `${q}: ${find(q).length}`);
  // Half a word is never read as more than it is.
  assert.ok(find('in').length < 200 && find('db be').slice(0, 3).some((e) => /bench/i.test(e.name)));
  assert.equal(find('leg ex')[0]!.name, 'Leg Extensions');
  // A search written for one exercise finds it first, whatever its words mean apart.
  assert.equal(find('prowler push')[0]!.name, 'Sled Push');
});

test('what you did lately comes before what you did long ago, and both before what you never did', () => {
  const c = { ...ctx, now: Date.parse('2026-12-20T00:00:00Z'), sessions: new Map([['cat-hammer-curls', 3], ['cat-concentration-curls', 3]]), lastDone: new Map([['cat-hammer-curls', '2026-06-01T00:00:00Z'], ['cat-concentration-curls', '2026-12-18T00:00:00Z']]) };
  assert.deepEqual(find('biceps', c).slice(0, 2).map((e) => e.id), ['cat-concentration-curls', 'cat-hammer-curls']);
});

test('the one being replaced is left out', () => {
  assert.ok(!find('bench', { ...ctx, mode: 'replace', replacing: byId('cat-bench') }).some((e) => e.id === 'cat-bench'));
});

test('filters hold with a search', () => {
  for (const e of find('press', ctx, { ...NO_FILTERS, equipment: ['dumbbell'] })) assert.ok(e.equipment.includes('dumbbell'), e.name);
});

test('what was found is narrowed by gear and muscles only some of it has', () => {
  const found = find('curl');
  const by = narrowings(found, NO_FILTERS);
  assert.ok(by.length > 1);
  for (const x of by) {
    const left = find('curl', ctx, narrow(NO_FILTERS, x));
    assert.ok(left.length > 0 && left.length < found.length, `${x.kind} ${x.id}`);
  }
  assert.deepEqual(narrowings(find('incline dumbbell press').slice(0, 1), NO_FILTERS), []);
  // Tap after tap the list only gets shorter.
  for (const q of ['bench press', 'row', 'legs']) {
    let f = NO_FILTERS;
    for (let n = find(q).length; ; ) {
      const [next] = narrowings(find(q, ctx, f), f);
      if (!next) break;
      f = narrow(f, next);
      const now = find(q, ctx, f).length;
      assert.ok(now > 0 && now < n, `${q}: ${n} to ${now} with ${next.id}`);
      n = now;
    }
  }
  const cable = narrow(NO_FILTERS, { kind: 'equipment', id: 'cable' });
  assert.ok(!narrowings(find('curl', ctx, cable), cable).some((x) => x.id === 'cable'));
});

test('the movement pattern filter is strict', () => {
  const res = allExercises(items, { ...NO_FILTERS, patterns: ['hip-hinge'] }, ctx);
  assert.ok(res.length > 3 && res.every((e) => e.movementPattern === 'hip-hinge'));
});

test('hard filters apply with or without a search', () => {
  const f = { ...NO_FILTERS, equipment: ['kettlebell' as const] };
  const all = allExercises(items, f, ctx);
  assert.ok(all.length > 5 && all.every((e) => e.equipment.includes('kettlebell')));
  const rows = searchExercises(items, 'row', f, ctx);
  assert.ok(rows.length > 0 && rows.every((e) => e.equipment.includes('kettlebell')));
  const fav = allExercises(items, { ...NO_FILTERS, favorites: true }, { ...ctx, favorites: new Set(['cat-plank']) });
  assert.deepEqual(fav.map((e) => e.id), ['cat-plank']);
  const mine = allExercises([...items, { ...byId('cat-plank'), id: 'u1', name: 'My plank', custom: true }], { ...NO_FILTERS, mine: true }, ctx);
  assert.deepEqual(mine.map((e) => e.id), ['u1']);
});

test('rows name their real gear and the muscle that works most', () => {
  assert.deepEqual(byId('cat-pullups').equipment, ['pull-up-bar', 'belt']);
  assert.deepEqual(byId('cat-band-assisted-pull-up').equipment, ['bands', 'pull-up-bar']);
  assert.equal(exerciseLine(byId('cat-pullups-bodyweight')), 'Bodyweight · Lats');
  assert.equal(exerciseLine(byId('cat-pullups')), 'Pull-up bar · Lats');
  const other = items.filter((e) => e.equipment.includes('other')).map((e) => e.id);
  assert.ok(other.length <= 5, other.join(', '));
});

test('names that read the same are caught before a duplicate is made', () => {
  const hit = (n: string) => sameNamed(items, n).map((e) => e.name);
  assert.ok(hit('push sled').includes('Sled Push'));
  assert.ok(hit('pull ups').includes('Pullups'));
  assert.deepEqual(hit('Landmine wombat press'), []);
  const sled = items.find((e) => e.name === 'Sled Push')!;
  assert.deepEqual(sameNamed(items, 'Sled Push', sled.id).map((e) => e.name), []);
});

test('adding to a workout: trained muscles sink, their partners and the gear in use rise', () => {
  const bench = byId('cat-bench');
  const session = sessionContext([{ exercise: bench, sets: 12 }]);
  const adding: SearchContext = { ...ctx, mode: 'add', session };
  const box = emptyBox(items, NO_FILTERS, adding);
  assert.ok(box.suggested.length > 0);
  const trained = [...session.load].filter(([, l]) => l >= 1).map(([g]) => g);
  const partners = new Set(trained.flatMap((g) => COMPLEMENTARY_MUSCLES[g] ?? []).filter((g) => !trained.includes(g)));
  for (const e of box.suggested) {
    const g = muscleGroupShares(e.muscles);
    assert.ok((g.get('chest') ?? 0) < 0.2, `${e.name} trains chest again`);
    assert.ok([...partners].some((p) => (g.get(p) ?? 0) >= 0.2), `${e.name} complements nothing trained`);
  }
  assert.ok(box.suggested.some((e) => (muscleGroupShares(e.muscles).get('upper-back') ?? 0) >= 0.2), 'a back exercise answers the chest');
  assert.ok(box.suggested.slice(0, 3).some((e) => e.equipment.includes('barbell')), 'gear already in use is lifted');
});

test('an empty box shows favourites and recent ones, newest first', () => {
  const c: SearchContext = {
    ...ctx,
    favorites: new Set(['cat-plank']),
    lastDone: new Map([
      ['cat-bench', '2026-12-10T10:00:00Z'],
      ['cat-rdl', '2026-12-13T10:00:00Z'],
    ]),
  };
  const box = emptyBox(items, NO_FILTERS, c);
  assert.deepEqual(box.favorites.map((e) => e.id), ['cat-plank']);
  assert.deepEqual(box.recent.map((e) => e.id), ['cat-rdl', 'cat-bench']);
  assert.deepEqual(box.suggested, [], 'nothing to complement in the Library');
});

test('a single-value picker replaces its first value and keeps the rest', () => {
  assert.deepEqual(firstOf(['chest', 'triceps'], 'back'), ['back', 'triceps']);
  assert.deepEqual(firstOf(['chest', 'triceps'], 'triceps'), ['triceps']);
  assert.deepEqual(firstOf(['chest', 'triceps'], null), ['triceps']);
  assert.deepEqual(firstOf([], 'chest'), ['chest']);
});
