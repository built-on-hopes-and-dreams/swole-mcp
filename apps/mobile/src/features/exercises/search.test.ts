import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exerciseSchema, muscleGroupShares } from '@swole/shared';
import type { LibraryExercise } from './library';
import { exerciseLine } from './present';
import { NO_FILTERS, NO_SESSION, COMPLEMENTARY_MUSCLES, chipsOf, emptyBox, openChips, readQuery, sessionContext, tapChip, firstOf, shownChips, crossOutChip, wantedText, type SuggestedChip, sameNamed, searchExercises, words, type SearchContext } from './search';

const snapshot = JSON.parse(readFileSync(new URL('./catalog-snapshot.json', import.meta.url), 'utf8')) as { exercises: unknown[] };
const items: LibraryExercise[] = snapshot.exercises.map((d) => ({ ...exerciseSchema.parse(d), custom: false, deleted: false, changedAt: null }));
const ctx: SearchContext = { mode: 'browse', favorites: new Set(), sessions: new Map(), lastDone: new Map(), session: NO_SESSION, now: Date.parse('2026-12-14T12:00:00Z') };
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
  assert.deepEqual(r.patterns, ['incline-press']);
  assert.deepEqual(readQuery('lower back').muscles, ['lower-back']);
});

test('a name typed out comes first, and prefixes already find it', () => {
  assert.equal(top('barbell curl')[0]!.id, 'cat-barbell-curl');
  assert.equal(top('plank')[0]!.id, 'cat-plank');
  assert.ok(top('lat pull').some((e) => e.id === 'cat-lat-pulldown'));
  assert.ok(top('pulld').every((e) => /pulldown/i.test(e.name)));
});

test('suggested chips put what fits them first, and are strict only once tapped', () => {
  const fits = (e: LibraryExercise) => e.equipment.includes('dumbbell') && (muscleGroupShares(e.muscles).get('chest') ?? 0) >= 0.2;
  const res = searchExercises(items, 'db chest', NO_FILTERS, ctx);
  const firstMiss = res.findIndex((e) => !fits(e));
  assert.ok(firstMiss > 3, `only ${firstMiss} dumbbell chest exercises lead`);
  assert.ok(res.slice(firstMiss).some((e) => !fits(e)), 'untapped chips leave the others in the list');
  let f = NO_FILTERS;
  for (const c of chipsOf(readQuery('db chest'))) f = tapChip(f, c);
  const strict = searchExercises(items, 'db chest', f, ctx);
  assert.ok(strict.length > 3 && strict.every(fits));
  assert.deepEqual(openChips(chipsOf(readQuery('db chest')), f), []);
  for (const e of top('hamstring', 10)) assert.ok((muscleGroupShares(e.muscles).get('hamstrings') ?? 0) >= 0.2, e.name);
});

test('push and pull suggest their movement families, and hammies are hamstrings', () => {
  const push = readQuery('push');
  assert.ok(push.patterns.includes('horizontal-press') && push.patterns.includes('vertical-press'));
  assert.deepEqual(push.words, ['push'], 'the word still matches names such as Push Press');
  for (const e of top('push', 10)) assert.ok(push.patterns.includes(e.movementPattern) || /push/i.test(e.name), e.name);
  assert.ok(readQuery('pull').patterns.includes('vertical-pull'));
  assert.deepEqual(readQuery('hammies').muscles, ['hamstrings']);
});

test('an avoid chip sinks what it names, and is strict once tapped', () => {
  const avoid: SuggestedChip = { kind: 'equipment', id: 'machine', avoid: true };
  const want: SuggestedChip = { kind: 'muscle', id: 'chest', avoid: false };
  const res = searchExercises(items, 'chest', NO_FILTERS, ctx, { suggested: [want, avoid] });
  const firstMachine = res.findIndex((e) => e.equipment.includes('machine'));
  assert.ok(firstMachine > 5, `a machine is ${firstMachine}th`);
  const strict = searchExercises(items, 'chest', tapChip(NO_FILTERS, avoid), ctx, { suggested: [want] });
  assert.ok(strict.length > 5 && strict.every((e) => !e.equipment.includes('machine')));
});

test('the movement pattern filter is strict', () => {
  const res = searchExercises(items, '', { ...NO_FILTERS, patterns: ['hip-hinge'] }, ctx);
  assert.ok(res.length > 3 && res.every((e) => e.movementPattern === 'hip-hinge'));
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
  const lifted = top('curl', 30, { ...ctx, favorites: new Set([pick]), sessions: new Map([[pick, 12]]) }).map((e) => e.id);
  assert.ok(lifted.indexOf(pick) < 20);
});

test('replacing an exercise puts the same movement first', () => {
  const res = top('', 10, { ...ctx, mode: 'replace', replacing: byId('cat-bench') });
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

test('gear named only in a phrase is suggested; the bare word stays a name', () => {
  assert.deepEqual(readQuery('trap bar deadlift').equipment, ['trap-bar']);
  assert.equal(top('trap bar deadlift')[0]!.id, 'cat-trap-bar-deadlift');
  assert.deepEqual(readQuery('pull up bar').equipment, ['pull-up-bar']);
  for (const e of top('pull up bar', 6)) assert.ok(e.equipment.includes('pull-up-bar'), e.name);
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
  // "sled" also suggests the Sled chip, which only re-ranks: the name still comes first.
  assert.equal(names('sled push')[0], 'Sled Push');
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
  // Typing too: a chest exercise ranks lower once chest is trained.
  const plain = searchExercises(items, 'press', NO_FILTERS, ctx).map((e) => e.id);
  const during = searchExercises(items, 'press', NO_FILTERS, adding).map((e) => e.id);
  const chestPress = plain.find((id) => byId(id).movementPattern === 'horizontal-press' && id !== bench.id)!;
  assert.ok(during.indexOf(chestPress) > plain.indexOf(chestPress));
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

test('done recently lifts an exercise more than done long ago', () => {
  const plain = top('curl', 40).map((e) => e.id);
  const [a, b] = [plain[25]!, plain[26]!];
  const c: SearchContext = { ...ctx, lastDone: new Map([[a, '2026-06-01T00:00:00Z'], [b, '2026-12-13T00:00:00Z']]) };
  const ranked = top('curl', 40, c).map((e) => e.id);
  assert.ok(ranked.indexOf(b) < ranked.indexOf(a));
});

test('meaning: listed above its floor with no word in common, and blended with the words', () => {
  const butterfly = byId('cat-butterfly');
  const meaning = new Map(items.map((e) => [e.id, e.id === butterfly.id ? 0.8 : 0.05]));
  const res = searchExercises(items, 'squeeze pecs machine together', NO_FILTERS, ctx, { meaning, suggested: [] });
  assert.equal(res[0]!.id, butterfly.id);
  assert.equal(res.length, 1, 'below the floor and with no word match, nothing else is listed');
  // The words still count: Plank names itself and its movement, so it leads; Butterfly is listed on meaning alone.
  const named = searchExercises(items, 'plank', NO_FILTERS, ctx, { meaning: new Map([['cat-plank', 0.5], [butterfly.id, 0.9]]) });
  assert.equal(named[0]!.id, 'cat-plank');
  assert.ok(named.some((e) => e.id === butterfly.id), 'Butterfly is listed on meaning alone');
});

test('"no barbell" makes no barbell chip and never matches barbell names; avoiding is the assistant\'s job', () => {
  for (const text of ['squat no barbell', 'squat without a barbell']) {
    const q = readQuery(text);
    assert.deepEqual(q.equipment, [], text);
    assert.deepEqual(q.named, ['squat'], text);
    assert.ok(!chipsOf(q).some((c) => c.kind === 'equipment'), text);
    const res = searchExercises(items, text, NO_FILTERS, ctx);
    const squats = searchExercises(items, 'squat', NO_FILTERS, ctx);
    assert.deepEqual(res.map((e) => e.id), squats.map((e) => e.id), `${text} lists what "squat" lists`);
  }
  // A pure negation lists everything (in the usual order), not the barbell exercises.
  const all = searchExercises(items, '', NO_FILTERS, ctx);
  assert.deepEqual(searchExercises(items, 'no barbell', NO_FILTERS, ctx).map((e) => e.id), all.map((e) => e.id));
  // "no equipment" still means bodyweight.
  assert.deepEqual(readQuery('no equipment').equipment, ['bodyweight']);
  assert.deepEqual(readQuery('squat no equipment').equipment, ['bodyweight']);
  // Everything after the negation is left out, patterns included: no chip for any of it.
  for (const text of ['no barbell or dumbbell', 'avoid push', 'no squats', 'no pull up bar', 'not barbell', 'legs without a machine or cables']) {
    const q = readQuery(text);
    const chips = chipsOf(q).filter((c) => !(text.startsWith('legs') && c.kind === 'muscle'));
    assert.deepEqual(chips, [], `${text}: ${JSON.stringify(chips)}`);
  }
  assert.deepEqual(readQuery('legs without a machine or cables').named, words('legs'));
});

test('crossing out the chips a word made gives the word back to names', () => {
  const home = chipsOf(readQuery('home'));
  assert.ok(home.length >= 3);
  const named = (...ws: string[]) => items.filter((e) => ws.every((w) => e.name.toLowerCase().split(/[^a-z0-9]+/).includes(w))).map((e) => e.id).sort();
  // All of "home"'s chips crossed out: "home" is a plain name word again, so only names with it show.
  const crossed = searchExercises(items, 'home', NO_FILTERS, ctx, { suggested: [] });
  assert.deepEqual(crossed.map((e) => e.id).sort(), named('home'));
  // "db" with its chip crossed out: names with both "db" and "press".
  assert.deepEqual(readQuery('db press', (c) => c.kind === 'equipment').words, ['db', 'press']);
  const db = searchExercises(items, 'db press', NO_FILTERS, ctx, { suggested: [] });
  assert.ok(named('db', 'press').length > 0);
  assert.deepEqual(db.map((e) => e.id).sort(), named('db', 'press'));
});

test('a single-value picker replaces its first value and keeps the rest', () => {
  assert.deepEqual(firstOf(['chest', 'triceps'], 'back'), ['back', 'triceps']);
  assert.deepEqual(firstOf(['chest', 'triceps'], 'triceps'), ['triceps']);
  assert.deepEqual(firstOf(['chest', 'triceps'], null), ['triceps']);
  assert.deepEqual(firstOf([], 'chest'), ['chest']);
});

test('crossed-out chips: word chips follow their word, assistant chips stay out until cleared', () => {
  const none = { words: new Set<string>(), answers: new Set<string>() };
  const db: SuggestedChip = { kind: 'equipment', id: 'dumbbell', avoid: false };
  const legs = chipsOf(readQuery('legs'));
  // The assistant suggested Dumbbell for "legs"; the user crosses it out.
  let crossed = crossOutChip(db, legs, [db], none);
  assert.ok(!shownChips(legs, [db], NO_FILTERS, crossed).some((c) => c.id === 'dumbbell'));
  // It stays out when the assistant answers again.
  assert.ok(!shownChips(legs, [db], NO_FILTERS, crossed).some((c) => c.id === 'dumbbell'));
  // The user types "dumbbell": the word's own chip shows.
  const typed = chipsOf(readQuery('legs dumbbell'));
  assert.ok(shownChips(typed, [db], NO_FILTERS, crossed).some((c) => c.id === 'dumbbell'));
  // Both suggest it and the user crosses it out: after the word goes, the assistant's copy stays out.
  crossed = crossOutChip(db, typed, [db], none);
  assert.ok(!shownChips(typed, [db], NO_FILTERS, crossed).some((c) => c.id === 'dumbbell'));
  assert.ok(!shownChips(legs, [db], NO_FILTERS, { ...crossed, words: new Set() }).some((c) => c.id === 'dumbbell'));
});

test('what the query asks for, without what it leaves out', () => {
  assert.equal(wantedText('Squat no barbell'), 'squat');
  assert.equal(wantedText('İncline press no barbell'), 'i̇ncline press');
  assert.equal(wantedText('  squat, without a barbell or dumbbell'), 'squat,');
  assert.equal(wantedText('no barbell'), '');
  assert.equal(wantedText('squat no equipment'), 'squat no equipment');
  assert.deepEqual(readQuery('without equipment').equipment, ['bodyweight']);
});

test('a word chip crossed out before the assistant answers stays out of its answer', () => {
  const none = { words: new Set<string>(), answers: new Set<string>() };
  const db: SuggestedChip = { kind: 'equipment', id: 'dumbbell', avoid: false };
  const crossed = crossOutChip(db, chipsOf(readQuery('dumbbell')), [], none);
  // The word is deleted (the screen forgets the words' entry), then the assistant suggests it.
  assert.ok(!shownChips([], [db], NO_FILTERS, { ...crossed, words: new Set() }).some((c) => c.id === 'dumbbell'));
});

test('only things to avoid: every exercise is listed, the avoided ones below', () => {
  const avoid: SuggestedChip = { kind: 'equipment', id: 'barbell', avoid: true };
  const res = searchExercises(items, 'no barbell', NO_FILTERS, ctx, { suggested: [avoid] });
  assert.equal(res.length, items.length);
  const firstBarbell = res.findIndex((e) => e.equipment.includes('barbell'));
  assert.ok(res.slice(firstBarbell).every((e) => e.equipment.includes('barbell')), 'nothing without a barbell comes after one with it');
  // Once meaning answers for what is wanted, its floor decides again.
  const butterfly = byId('cat-butterfly');
  const meaning = new Map(items.map((e) => [e.id, e.id === butterfly.id ? 0.8 : 0.05]));
  const byMeaning = searchExercises(items, 'жим no barbell', NO_FILTERS, ctx, { suggested: [avoid], meaning });
  assert.deepEqual(byMeaning.map((e) => e.id), [butterfly.id]);
});
