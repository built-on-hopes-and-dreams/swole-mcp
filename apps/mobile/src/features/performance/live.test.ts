import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { exerciseSchema, isoAtOffset, type TemplateExercise, type Workout } from '@swole/shared';
import { catalogOf, testEngine } from '../../../test/node-sqlite';
import { createExerciseLibrary, LIBRARY_TABLES } from '../exercises/library';
import { createTemplateStore } from '../templates/templates';
import { createActiveWorkoutStore } from '../workout/active';
import { WORKOUT_TABLES } from '../workout/read';
import { createLiveRecords, type MedalNews } from './live';
import { exercisePrs, setMedals } from './present';
import { rankAgainstLog } from './records';

const ME = '00000000-0000-4000-8000-000000000001';
const CATALOG = [
  catalogOf([
    exerciseSchema.parse({ id: 'cat-bench', name: 'Bench', metrics: ['load', 'reps'] }),
    exerciseSchema.parse({ id: 'cat-dip', name: 'Dip', metrics: ['added_load', 'reps'], bodyFraction: 0.9 }),
  ]),
];

/** The phone's wiring (UserScope): live medals follow the running workout and the log. */
async function setup(exercise: Omit<TemplateExercise, 'id' | 'sets' | 'templateExerciseId'>, values: Record<string, number>) {
  let clock = Date.parse('2026-12-14T10:00:00.000Z');
  const { engine } = testEngine(ME, { catalog: CATALOG, now: () => new Date((clock += 60_000)) });
  const library = createExerciseLibrary(engine);
  const templates = createTemplateStore(engine);
  const active = createActiveWorkoutStore(engine);
  const live = createLiveRecords(engine, library);
  active.subscribe((s) => live.update(s.workout));
  engine.subscribe([...WORKOUT_TABLES, ...LIBRARY_TABLES, 'body_measurements'], () => live.update(active.getState().workout));
  const ex: TemplateExercise = {
    ...exercise,
    id: randomUUID(),
    templateExerciseId: null, supersetId: null, progression: null,
    sets: Array.from({ length: 2 }, () => ({ id: randomUUID(), type: 'main' as const, values, restSec: null, note: '', templateSetId: null, turn: null, doneAt: null })),
  };
  templates.editor.actions.open(null, { name: exercise.name, note: '', exercises: [ex] });
  const saved = await templates.editor.actions.save();
  assert.ok(saved.ok);
  const start = async () => {
    active.actions.start(saved.template);
    await engine.settled();
    live.update(active.getState().workout); // the scope's first ranking, which makes no news
    const e = active.getState().workout!.exercises[0]!;
    return { e, sets: e.sets };
  };
  const finish = async (): Promise<Workout> => {
    active.actions.rename(exercise.name);
    return (await active.actions.finish())!;
  };
  /** Runs an action and waits for it to land on the phone. */
  const act = async (fn: () => void) => {
    fn();
    await engine.settled();
  };
  /** The engine's clock as the phone reads it (the last command's time). */
  const clockIso = () => new Date(clock).toISOString();
  return { engine, library, active, live, start, finish, act, clockIso };
}

test('live medals: a tick makes news, a reset clears it, finishing keeps the medals', async () => {
  const { active, live, start, finish, act } = await setup({ exerciseId: 'cat-bench', name: 'Bench', metrics: ['load', 'reps'], setTypes: ['main'], display: {}, note: '', supersetId: null, progression: null }, { load: 100, reps: 5 });
  const news: MedalNews[] = [];
  const batches: MedalNews[][] = [];
  const cleared: string[] = [];
  let resets = 0;
  live.listen({
    onNews: (b) => {
      batches.push(b);
      news.push(...b);
    },
    onCleared: (id) => cleared.push(id),
    onReset: () => resets++,
  });
  // First session: 100 × 5 twice. Nothing to beat, so no medals.
  {
    const { e, sets } = await start();
    for (const s of sets) await act(() => active.actions.completeSet(e.id, s.id));
    assert.equal(news.length, 0);
    assert.deepEqual((await finish()).records, []);
  }
  // Second session: 105 × 5 is a new best.
  const { e, sets } = await start();
  await act(() => active.actions.setValue(e.id, sets[0]!.id, 'load', 105));
  assert.equal(news.length, 0, 'editing an open set makes no news');
  await act(() => active.actions.completeSet(e.id, sets[0]!.id));
  assert.equal(news.length, 1);
  assert.equal(news[0]!.setId, sets[0]!.id);
  assert.deepEqual(news[0]!.medals.map((m) => [m.metric, m.medal]), [['e1rm', 1], ['heaviest', 1], ['set_volume', 1]]);
  assert.equal(live.getState().bySet[sets[0]!.id], 1);
  // Reset: the medal goes, and the notice with it.
  await act(() => active.actions.resetSet(e.id, sets[0]!.id));
  assert.equal(live.getState().bySet[sets[0]!.id], undefined);
  assert.ok(cleared.includes(sets[0]!.id));
  // Ticked again, then the second set (100 × 5, a tie): one more piece of news, for set 1 only.
  await act(() => active.actions.completeSet(e.id, sets[0]!.id));
  await act(() => active.actions.completeSet(e.id, sets[1]!.id));
  assert.equal(news.filter((n) => n.setId === sets[0]!.id).length, 2);
  assert.equal(news.some((n) => n.setId === sets[1]!.id), false);
  // Session volume 1025 beats 1000: gold for the session total, in the same batch as the tick
  // that pushed it there, so the two make one notice.
  assert.ok(news.some((n) => n.setId === null && n.medals[0]!.metric === 'session_volume'));
  assert.ok(batches.every((b) => b.filter((n) => n.setId !== null).length <= 1));
  // Unticking set 1 re-ranks set 2 (100 × 5 is now the day's best) quietly: no news for it.
  const before = news.length;
  await act(() => active.actions.resetSet(e.id, sets[0]!.id));
  assert.equal(news.length, before, 'a re-rank caused by an untick makes no news');
  await act(() => active.actions.completeSet(e.id, sets[0]!.id));
  const done = await finish();
  assert.deepEqual(
    done.records.map((r) => [r.kind, r.rank, r.setId === null ? 'session' : r.setId === sets[0]!.id ? 'set1' : 'other']).sort(),
    [['e1rm', 1, 'set1'], ['heaviest', 1, 'set1'], ['session_volume', 1, 'session'], ['set_volume', 1, 'set1']],
  );
  assert.equal(live.getState().workoutId, null, 'nothing live once it finished');
  assert.ok(resets >= 1, 'finishing clears the notices');
});

test('live medals: the finish stores what the live ranking showed, with the body weight of the latest weigh-in by the start', async () => {
  const { engine, library, active, live, start, finish, act, clockIso } = await setup({ exerciseId: 'cat-dip', name: 'Dips', metrics: ['added_load', 'reps'], setTypes: ['main'], display: {}, note: '', supersetId: null, progression: null }, { added_load: 10, reps: 8 });
  // The account's manual source, as sign-up makes it on the server (the snapshot brings it).
  engine.sql.runSync(`INSERT INTO data_sources (owner_id, id, kind, label) VALUES (?, ?, 'manual', 'Swole')`, ME, randomUUID());
  // Weigh-ins written at other offsets than the workouts: the phone orders and compares them by instant.
  await engine.run('log_weight', { massKg: 80, at: '2026-12-01T13:30:00.000+05:30' });
  const session = async (loads: number[]) => {
    const { e } = await start();
    for (const [i, s] of e.sets.entries()) await act(() => active.actions.setValue(e.id, s.id, 'added_load', loads[i]!));
    for (const s of e.sets) await act(() => active.actions.completeSet(e.id, s.id));
    const ranks = live.getState().ranks;
    return { done: await finish(), ranks };
  };
  await session([10, 10]);
  // A weigh-in 30 s after the start doesn't move this workout's body weight, live or finished, though
  // its text at -08:00 sorts before the start's (as text, "02:11:30-08:00" < "10:11:00Z").
  const second = session([15, 12.5]);
  await engine.run('log_weight', { massKg: 95, at: isoAtOffset(new Date(Date.parse(clockIso()) + 30_000).toISOString(), -480) });
  const { done, ranks } = await second;
  assert.equal(done.bodyMassKg, 80, 'the finish took the latest weigh-in');
  assert.ok(done.records.length > 0, 'a heavier session earns medals');
  const fresh = rankAgainstLog(engine, library, done, 80);
  const key = (r: { kind: string; rank: number; setId: string | null; value: number }) => `${r.kind}|${r.rank}|${r.setId}|${r.value}`;
  assert.deepEqual(done.records.map(key).sort(), fresh.records.map(key).sort());
  assert.ok(ranks, 'the live ranks existed before finishing');
  assert.deepEqual(ranks.records.map(key).sort(), done.records.map(key).sort(), 'the live medals are the finished ones');
  // Body mass counts: the best set's e1RM uses 0.9 × 80 + 15 kg, not 15 kg alone.
  const e1 = done.records.find((r) => r.kind === 'e1rm');
  assert.ok(e1 && e1.value > 80, `e1RM includes body mass (got ${e1?.value})`);
});

/** Dec 31: 30, 30 and 35 kg for 12 on Butterfly said "Best ever session" and "PRs 1", and no set wore a medal. */
for (const [earlier, sets] of [
  ['with an earlier set as good as today\'s best', [35, 30]],
  ['with no earlier set as good', [32.5, 30]],
] as const)
  test(`the last tick of a session ${earlier}: the set's medal and the session's both count, live and saved`, async () => {
    const { active, live, start, finish, act } = await setup({ exerciseId: 'cat-bench', name: 'Butterfly', metrics: ['load', 'reps'], setTypes: ['main'], display: {}, note: '', supersetId: null, progression: null }, { load: 30, reps: 12 });
    const batches: MedalNews[][] = [];
    live.listen({ onNews: (b) => batches.push(b) });
    const before = await start();
    for (const [i, s] of before.sets.entries()) {
      await act(() => active.actions.setValue(before.e.id, s.id, 'load', sets[i]!));
      await act(() => active.actions.completeSet(before.e.id, s.id));
    }
    await finish();
    const { e } = await start();
    await act(() => active.actions.addSet(e.id));
    const now = active.getState().workout!.exercises[0]!.sets;
    for (const [i, s] of now.entries()) {
      await act(() => active.actions.setValue(e.id, s.id, 'load', [30, 30, 35][i]!));
      await act(() => active.actions.setValue(e.id, s.id, 'reps', 12));
    }
    batches.length = 0;
    for (const s of now) await act(() => active.actions.completeSet(e.id, s.id));
    const { ranks, bySet, count } = live.getState();
    const beaten = sets[0] < 35;
    const prs = exercisePrs(ranks!.records, new Set([e.id]));
    assert.equal(bySet[now[2]!.id], beaten ? 1 : undefined, 'the set wears one only when no earlier set was as good');
    assert.equal(prs.records.some((r) => r.setId === null && r.kind === 'session_volume' && r.rank === 1), true);
    assert.equal(prs.count, count, "the exercise's PRs are the workout's");
    assert.deepEqual(batches.at(-1)!.map((n) => (n.setId ? 'set' : 'session')), beaten ? ['set', 'session'] : ['session']);
    const done = await finish();
    const saved = exercisePrs(done.records, new Set([e.id]));
    assert.deepEqual([saved.count, saved.best], [prs.count, prs.best], 'saved as shown');
    assert.deepEqual([...setMedals(done.records)], Object.entries(bySet), 'the same sets, the same medals');
  });
