import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { blocksOf, exerciseSchema, templateChanges, type TemplateExercise, type Workout } from '@swole/shared';
import { catalogOf, testEngine } from '../../../test/node-sqlite';
import { createTemplateStore } from '../templates/templates';
import { createActiveWorkoutStore } from './active';
import { planAdvance } from './autoAdvance';
import { saveTemplateFrom, templateEditedSince, updateTemplateFrom } from '../templates/fromWorkout';

const ME = '00000000-0000-4000-8000-000000000001';
const CATALOG = [catalogOf([exerciseSchema.parse({ id: 'cat-bench', name: 'Bench', metrics: ['load', 'reps'] }), exerciseSchema.parse({ id: 'cat-ohp', name: 'OHP', metrics: ['load', 'reps'] })])];

const exercise = (exerciseId: string, name: string, sets = 3): TemplateExercise => ({
  id: randomUUID(),
  exerciseId,
  name,
  metrics: ['load', 'reps'],
  setTypes: ['main'],
  display: {},
  note: '',
  templateExerciseId: null, supersetId: null, progression: null,
  sets: Array.from({ length: sets }, () => ({ id: randomUUID(), type: 'main' as const, values: { load: 60, reps: 8 }, restSec: 90, note: '', templateSetId: null, turn: null, doneAt: null })),
});

async function setup() {
  let clock = Date.parse('2026-12-14T10:00:00.000Z');
  const { engine } = testEngine(ME, { catalog: CATALOG, now: () => new Date(clock) });
  const advance = (ms: number) => (clock += ms);
  const templates = createTemplateStore(engine);
  const active = createActiveWorkoutStore(engine);
  templates.editor.actions.open(null, { name: 'Push', note: '', exercises: [exercise('cat-bench', 'Bench'), exercise('cat-ohp', 'OHP')] });
  const saved = await templates.editor.actions.save();
  assert.ok(saved.ok);
  const tpl = saved.template;
  const pending = () => engine.sql.getAllSync<{ command: string }>('SELECT command FROM _pending ORDER BY id').map((r) => r.command);
  // A workout from the template: two sets of Bench done, one set added to OHP and ticked.
  const doWorkout = async (): Promise<{ done: Workout; plan: Workout }> => {
    active.actions.start(tpl);
    await engine.settled();
    const w = active.getState().workout!;
    const [bench, ohp] = w.exercises;
    advance(60_000);
    active.actions.completeSet(bench!.id, bench!.sets[0]!.id);
    active.actions.completeSet(bench!.id, bench!.sets[1]!.id);
    active.actions.addSet(ohp!.id);
    await engine.settled();
    const added = active.getState().workout!.exercises[1]!.sets.at(-1)!;
    active.actions.completeSet(ohp!.id, added.id);
    active.actions.rename('Push');
    advance(60_000);
    const done = (await active.actions.finish())!;
    return { done, plan: active.getState().lastPlan! };
  };
  return { engine, templates, active, tpl, doWorkout, pending, advance };
}

test('a workout from a template: its exercises and sets link to the template, and only done sets are kept', async () => {
  const { tpl, doWorkout } = await setup();
  const { done, plan } = await doWorkout();
  assert.equal(done.templateId, tpl.id);
  assert.deepEqual(done.exercises[0]!.sets.map((s) => s.templateSetId), tpl.exercises[0]!.sets.slice(0, 2).map((s) => s.id));
  assert.equal(done.exercises[1]!.templateExerciseId, tpl.exercises[1]!.id);
  assert.deepEqual(done.exercises.map((e) => e.sets.length), [2, 1]);
  // The plan keeps every set, done or not: "Update template" compares against it.
  assert.deepEqual(plan.exercises.map((e) => e.sets.length), [3, 4]);
});

test('after a template workout: Update rewrites the template and leaves nothing to update; again is harmless', async () => {
  const { engine, templates, active, tpl, doWorkout } = await setup();
  const { done, plan } = await doWorkout();
  assert.deepEqual(templateChanges(plan, tpl).map((c) => c.kind), ['sets']);
  const deps = { templates, actions: active.actions };
  const updated = await updateTemplateFrom(deps, done.id, tpl.id, plan);
  assert.equal(updated?.id, tpl.id);
  assert.deepEqual(templateChanges(plan, templates.get(tpl.id)!.template), []);
  // A second tap does the same again.
  await updateTemplateFrom(deps, done.id, tpl.id, plan);
  assert.deepEqual(templateChanges(plan, templates.get(tpl.id)!.template), []);
  assert.equal(engine.aggregate('workout', { id: done.id })!.value.templateId, tpl.id);
  const dirty = engine.sql.getAllSync<{ exercise_id: string }>('SELECT exercise_id FROM stats_dirty ORDER BY exercise_id').map((r) => r.exercise_id);
  assert.deepEqual(dirty, ['cat-bench', 'cat-ohp'], 'the finished workout marks its exercises for the stats');
});

test('after a template workout: Keep changes nothing; Save as new links the workout to "Push 2"', async () => {
  const { engine, templates, active, tpl, doWorkout } = await setup();
  const first = await doWorkout();
  assert.deepEqual(templates.get(tpl.id)!.template, tpl, 'Keep: the template stays as it was');
  const second = await doWorkout();
  const copy = await saveTemplateFrom({ templates, actions: active.actions }, second.done.id, second.plan, second.done.name, true);
  assert.equal(copy.name, 'Push 2');
  assert.equal(engine.aggregate('workout', { id: first.done.id })!.value.templateId, tpl.id);
  assert.equal(engine.aggregate('workout', { id: second.done.id })!.value.templateId, copy.id);
  // The recap's plan now names the new template's rows, so it offers no update of it.
  const relinked = active.getState().lastPlan!;
  assert.equal(relinked.templateId, copy.id);
  assert.deepEqual(templateChanges(relinked, templates.get(copy.id)!.template), []);
});

test('Update is one command: refused (the workout is gone), the template is not changed either', async () => {
  const { engine, templates, active, tpl, doWorkout, pending } = await setup();
  const { done, plan } = await doWorkout();
  await engine.run('delete_workout', { workoutId: done.id });
  const before = pending();
  await assert.rejects(updateTemplateFrom({ templates, actions: active.actions }, done.id, tpl.id, plan), { code: 'not_found' });
  assert.deepEqual(templates.get(tpl.id)!.template, tpl, 'template as it was');
  assert.deepEqual(pending(), before, 'nothing queued to sync');
});

test('Save as a new template from a blank workout links the workout in the same command', async () => {
  const { engine, templates, active, pending } = await setup();
  active.actions.start();
  await engine.settled();
  const w = active.getState().workout!;
  active.actions.addExercise({ id: 'cat-bench' } as never);
  await engine.settled();
  active.actions.completeSet(active.getState().workout!.exercises[0]!.id, active.getState().workout!.exercises[0]!.sets[0]!.id);
  active.actions.rename('Legs');
  const done = (await active.actions.finish())!;
  assert.equal(done.id, w.id);
  const tpl = await saveTemplateFrom({ templates, actions: active.actions }, done.id, active.getState().lastPlan!, 'Legs', true);
  assert.equal(tpl.name, 'Legs');
  assert.equal(engine.aggregate('workout', { id: done.id })!.value.templateId, tpl.id);
  assert.equal(pending().at(-1), 'save_workout_as_template');
});

test('typing sends one command when it pauses, or before the next action', async () => {
  const { engine, active, tpl, pending } = await setup();
  active.actions.start(tpl);
  await engine.settled();
  const before = pending().length;
  const bench = active.getState().workout!.exercises[0]!;
  const set = bench.sets[0]!;
  for (const load of [7, 70, 72.5]) active.actions.typeValue(bench.id, set.id, 'load', load);
  await engine.settled();
  assert.equal(pending().length, before, 'nothing sent while typing');
  active.actions.completeSet(bench.id, set.id);
  await engine.settled();
  assert.deepEqual(pending().slice(before), ['update_workout_set', 'complete_workout_set']);
  const done = active.getState().workout!.exercises[0]!.sets[0]!;
  assert.equal(done.values.load, 72.5);
  assert.ok(done.doneAt);
  // A typed name shows at once and is sent once.
  active.actions.rename('Pu');
  active.actions.rename('Push A');
  assert.equal(active.getState().workout!.name, 'Push A');
  active.actions.commitTyped();
  await engine.settled();
  assert.equal(pending().filter((c) => c === 'update_workout_details').length, 1);
  assert.equal(engine.aggregate('workout', { id: active.getState().workout!.id })!.value.name, 'Push A');
});

test('a workout left running for more than 24 hours ends at its last done set, and the finish says so', async () => {
  const { engine, active, tpl, advance } = await setup();
  active.actions.start(tpl);
  await engine.settled();
  const bench = active.getState().workout!.exercises[0]!;
  advance(30 * 60_000);
  active.actions.completeSet(bench.id, bench.sets[0]!.id);
  await engine.settled();
  const last = active.getState().workout!.exercises[0]!.sets[0]!.doneAt!;
  advance(30 * 3_600_000);
  active.actions.rename('Push');
  const done = (await active.actions.finish())!;
  assert.equal(Date.parse(done.endedAt!), Date.parse(last));
  assert.equal(active.getState().finishNotice?.workoutId, done.id);
  assert.match(active.getState().finishNotice!.message, /more than 24 hours/);
  // A normal finish carries no notice.
  active.actions.start(tpl);
  await engine.settled();
  active.actions.rename('Short');
  await active.actions.finish();
  assert.equal(active.getState().finishNotice, null);
});

test('one running workout at a time: start while one runs (or is starting) does nothing', async () => {
  const { engine, active, tpl } = await setup();
  active.actions.start(tpl);
  active.actions.start();
  await engine.settled();
  assert.equal(engine.read('workouts', { ended_at: null }).length, 1);
  assert.equal(active.getState().workout!.templateId, tpl.id);
  active.actions.cancel();
  await engine.settled();
  assert.equal(active.getState().workout, null);
  assert.equal(engine.read('workouts').length, 0);
});

test('start shows the workout at once (ADR 0003) with the ids its command makes; the stored rows keep every object', async () => {
  const { engine, active, tpl } = await setup();
  active.actions.start(tpl);
  // Synchronously, before the command has run: the screen's first frame has the whole plan.
  const shown = active.getState().workout!;
  assert.ok(shown);
  assert.equal(engine.read('workouts').length, 0);
  assert.deepEqual(shown.exercises.map((e) => [e.name, e.sets.length]), [['Bench', 3], ['OHP', 3]]);
  await engine.settled();
  const stored = engine.aggregate('workout', { id: shown.id })!.value;
  assert.equal(stored.id, shown.id);
  assert.deepEqual(stored.exercises.map((e) => [e.id, e.sets.map((s) => s.id)]), shown.exercises.map((e) => [e.id, e.sets.map((s) => s.id)]));
  // Unchanged exercises keep their objects, so no card re-mounts or re-renders when the rows land.
  const after = active.getState().workout!;
  assert.equal(after.exercises[0], shown.exercises[0]);
  // A blank start too.
  active.actions.cancel();
  await engine.settled();
  active.actions.start();
  const blank = active.getState().workout!;
  await engine.settled();
  assert.equal(active.getState().workout!.id, blank.id);
});

test('a start the phone refuses (its template is gone) shows nothing running once it lands', async () => {
  const { engine, active, tpl } = await setup();
  active.actions.start({ ...tpl, id: '00000000-0000-4000-8000-0000000000ff' });
  await engine.settled();
  await new Promise((r) => setImmediate(r)); // the start's own settling runs after the refusal
  assert.equal(active.getState().workout, null);
  assert.equal(active.getState().starting, false);
});

test("the offer notices this phone's own template edits made after the start, synced or not", async () => {
  const { engine, active, tpl, advance } = await setup();
  active.actions.start(tpl);
  await engine.settled();
  const w = active.getState().workout!;
  assert.equal(templateEditedSince(engine, tpl.id, w), false);
  advance(60_000);
  // An edit on this phone, not yet synced: the template's version hasn't moved.
  await engine.run('rename_template', { templateId: tpl.id, name: 'Push day' });
  assert.equal(engine.aggregate('template', { id: tpl.id })!.root.version, Number(w.templateVersion));
  assert.equal(templateEditedSince(engine, tpl.id, w), true);
});

test('a start from a template that is not on the phone starts nothing: never a pending start with no workout to show', async () => {
  const { engine } = testEngine(ME, { catalog: CATALOG });
  const active = createActiveWorkoutStore(engine);
  const t = { ...(await import('@swole/shared')).templateSchema.parse({ id: randomUUID(), name: 'Gone', exercises: [], createdAt: '2026-12-14T10:00:00.000Z', updatedAt: '2026-12-14T10:00:00.000Z' }) };
  active.actions.start(t);
  assert.deepEqual({ starting: active.getState().starting, workout: active.getState().workout }, { starting: false, workout: null });
  await engine.settled();
  assert.equal(engine.status().pending, 0);
});

test('a workout starts at the phone’s own UTC offset, so its day is the local one', async () => {
  // 20:00 UTC on 14 Dec is 01:30 on 15 Dec in India (UTC+05:30).
  const ist = () => Object.assign(new Date('2026-12-14T20:00:00.000Z'), { getTimezoneOffset: () => -330 });
  const { engine } = testEngine(ME, { catalog: CATALOG, now: ist });
  const active = createActiveWorkoutStore(engine);
  active.actions.start();
  await engine.settled();
  const [row] = engine.read('workouts');
  assert.equal(row!.utc_offset_min, 330);
  assert.equal(row!.day, '2026-12-15');
  assert.equal(active.getState().workout!.startedAt, '2026-12-15T01:30:00.000+05:30');
});

test('a start whose exercises have a progression rule shows, on its first frame, what the command stores (ADR 0069)', async () => {
  const { engine, active, tpl, doWorkout } = await setup();
  await doWorkout();
  await engine.run('set_exercise_preference', { exerciseId: 'cat-bench', progression: { climb: 'reps', from: 8, to: 8, step: 1, loadStepKg: 2.5, missLimit: null, deloadPercent: null, sets: [{ type: 'main' }, { type: 'main' }, { type: 'main' }, { type: 'main' }] } });
  // Looked at before it starts: the same sets, and nothing has started (ADR 0098).
  const preview = active.actions.preview(tpl)!;
  assert.equal(active.getState().workout, null);
  active.actions.start(tpl);
  const first = active.getState().workout!;
  await engine.settled();
  const stored = active.getState().workout!;
  assert.deepEqual(stored.exercises, first.exercises);
  const asked = (w: typeof preview) => w.exercises.map((e) => [e.exerciseId, e.progression, e.sets.map((x) => [x.type, x.values, x.restSec])]);
  assert.deepEqual(asked(preview), asked(first));
  // Two of its four sets were done last time: the same weight again, not more.
  assert.equal(stored.exercises[0]!.progression, 'same');
  assert.equal(stored.exercises[0]!.sets.length, 4);
  assert.equal(stored.exercises[1]!.progression, null);
});

test('a superset: made, put in another order, given a round, and split, each one change (ADR 0070)', async () => {
  const { engine, active, tpl } = await setup();
  active.actions.start(tpl);
  await engine.settled();
  const now = () => active.getState().workout!.exercises;
  const [a, b] = now().map((e) => e.id) as [string, string];
  active.actions.setSuperset([a, b]);
  await engine.settled();
  assert.ok(now()[0]!.supersetId && now()[0]!.supersetId === now()[1]!.supersetId);
  const turns = () => blocksOf(now())[0]!.turns;
  assert.deepEqual(turns().map((x) => x.member), [0, 1, 0, 1, 0, 1]);
  assert.deepEqual(turns().map((x) => x.set.restSec !== null), [false, true, false, true, false, true], 'rest at the end of each round');
  const ids = turns().map((x) => x.set.id);
  active.actions.setSuperset([a, b], [ids[0]!, ids[2]!, ids[1]!, ids[3]!, ids[4]!, ids[5]!]);
  await engine.settled();
  assert.deepEqual(turns().map((x) => x.member), [0, 0, 1, 1, 0, 1]);
  active.actions.addRound(a);
  await engine.settled();
  assert.equal(turns().length, 8);
  active.actions.splitSuperset(a);
  await engine.settled();
  assert.equal(blocksOf(now()).length, 2);
  assert.ok(now().every((e) => e.supersetId === null && e.sets.length === 4));
});

test("an exercise counts as finished once its last tick is saved, which is when completeSet and logTime resolve (the move to the next one asks then)", async () => {
  for (const how of ['tick', 'time'] as const) {
    const { engine, active, tpl } = await setup();
    active.actions.start(tpl);
    await engine.settled();
    const [bench, ohp] = active.getState().workout!.exercises;
    const finish = (id: string) => (how === 'tick' ? active.actions.completeSet(bench!.id, id) : active.actions.logTime(bench!.id, id, 30, engine.now().getTime()));
    // Sets of kilos and reps take no time: the clock case only needs its last one refused or saved, so it ticks the rest.
    for (const s of bench!.sets.slice(0, -1)) assert.equal(await active.actions.completeSet(bench!.id, s.id), true);
    const last = bench!.sets.at(-1)!.id;
    if (how === 'time') {
      assert.equal(await finish(last), false, 'a refused time is not a tick');
      assert.equal(planAdvance(active.getState().workout!, bench!.id), null);
      continue;
    }
    const ticked = finish(last);
    assert.equal(planAdvance(active.getState().workout!, bench!.id), null, 'not saved yet: asking now finds an open set');
    assert.equal(await ticked, true);
    assert.deepEqual(planAdvance(active.getState().workout!, bench!.id), { collapse: [bench!.id], open: [ohp!.id] });
    assert.equal(await active.actions.completeSet(bench!.id, last), false, 'done already');
  }
});
