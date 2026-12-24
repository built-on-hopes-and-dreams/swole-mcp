import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { exerciseSchema, templateSchema, type Template, type TemplateExercise } from '@swole/shared';
import { catalogOf, testEngine } from '../../../test/node-sqlite';
import type { Engine } from '../../data/engine';
import { createTemplateStore } from './templates';

const ME = '00000000-0000-4000-8000-000000000001';
let clock = Date.parse('2026-12-14T10:00:00.000Z');
const tick = () => new Date((clock += 1000)).toISOString();
const CATALOG = [catalogOf(['Bench', 'Squat', 'Row'].map((name) => exerciseSchema.parse({ id: `cat-${name.toLowerCase()}`, name, metrics: ['load', 'reps'] })))];

const exercise = (name: string, sets = 3): TemplateExercise => ({
  id: randomUUID(),
  exerciseId: `cat-${name.toLowerCase()}`,
  name,
  metrics: ['load', 'reps'],
  setTypes: ['main'],
  display: {},
  note: '',
  templateExerciseId: null, supersetId: null, progression: null,
  sets: Array.from({ length: sets }, () => ({ id: randomUUID(), type: 'main' as const, values: { load: 60, reps: 8 }, restSec: 90, note: '', templateSetId: null, turn: null, doneAt: null })),
});

function setup(engine: Engine = testEngine(ME, { catalog: CATALOG }).engine) {
  const store = createTemplateStore(engine, { now: tick });
  const pending = () => engine.sql.getAllSync<{ command: string }>('SELECT command FROM _pending ORDER BY id').map((r) => r.command);
  return { engine, store, pending };
}

const make = async (store: ReturnType<typeof setup>['store'], name: string, exercises = [exercise('Bench')]): Promise<Template> => {
  store.editor.actions.open(null, { name, note: '', exercises });
  const r = await store.editor.actions.save();
  assert.ok(r.ok, `saved ${name}`);
  return r.template;
};

test('editor: a new template saves, is listed, and is queued for sync as one command', async () => {
  const { store, pending } = setup();
  const t = await make(store, 'Push');
  assert.equal(templateSchema.parse(t).name, 'Push');
  assert.deepEqual(store.live().map((x) => x.name), ['Push']);
  assert.equal(store.editor.getState().draft, null);
  assert.deepEqual(pending(), ['create_template']);
});

test('editor: save refuses no name, no exercises, and a taken name (offering a free one)', async () => {
  const { store } = setup();
  await make(store, 'Push');
  const a = store.editor.actions;
  a.open(null);
  assert.deepEqual(await a.save(), { ok: false, reason: 'no-name' });
  a.rename('Legs');
  assert.deepEqual(await a.save(), { ok: false, reason: 'empty' });
  a.open(null, { name: 'Other', note: '', exercises: [exercise('Squat')] });
  a.rename('  push ');
  // Case and spaces don't make a new name; the offer keeps how they typed it.
  assert.deepEqual(await a.save(), { ok: false, reason: 'name-taken', suggestion: 'push 2' });
  a.rename('Push 2');
  const r = await a.save();
  assert.ok(r.ok && r.template.name === 'Push 2');
});

test('editor: an edit keeps ids and sends only what changed', async () => {
  const { store, pending } = setup();
  const t = await make(store, 'Push');
  const a = store.editor.actions;
  a.open(t.id);
  assert.equal(store.editor.getState().dirty, false);
  a.addSet(t.exercises[0]!.id);
  assert.equal(store.editor.getState().dirty, true);
  const r = await a.save();
  assert.ok(r.ok);
  assert.equal(r.template.id, t.id);
  assert.equal(r.template.exercises[0]!.id, t.exercises[0]!.id);
  assert.deepEqual(r.template.exercises[0]!.sets.slice(0, 3).map((s) => s.id), t.exercises[0]!.sets.map((s) => s.id));
  assert.equal(r.template.exercises[0]!.sets.length, 4);
  assert.equal(r.template.createdAt, t.createdAt);
  assert.deepEqual(pending(), ['create_template', 'add_template_set']);
});

test("editor: Save leaves alone what changed elsewhere and the draft didn't touch", async () => {
  const { engine, store } = setup();
  const t = await make(store, 'Push', [exercise('Bench'), exercise('Squat')]);
  const a = store.editor.actions;
  a.open(t.id);
  a.rename('Push day');
  // Meanwhile (an agent, another phone): a note on the squat.
  await engine.run('update_template_exercise', { instanceId: t.exercises[1]!.id, note: 'Belt' });
  const r = await a.save();
  assert.ok(r.ok);
  assert.equal(r.template.name, 'Push day');
  assert.equal(r.template.exercises[1]!.note, 'Belt');
});

test('editor: the draft survives a restart, and reopening the same template keeps it', async () => {
  const { engine, store } = setup();
  const t = await make(store, 'Pull');
  store.editor.actions.open(t.id);
  store.editor.actions.rename('Pull heavy');
  // Typing debounces the write; opening again writes at once.
  store.editor.actions.open(t.id);
  const again = setup(engine).store;
  const d = again.editor.getState().draft;
  assert.ok(d);
  assert.equal(d.id, t.id);
  assert.equal(d.name, 'Pull heavy');
  // Saved after the restart: still a diff against the template as it was opened.
  const r = await again.editor.actions.save();
  assert.ok(r.ok && r.template.name === 'Pull heavy');
});

test('delete archives, closes the editor on it, and restore renames on a clash', async () => {
  const { engine, store, pending } = setup();
  const t = await make(store, 'Legs');
  store.editor.actions.open(t.id);
  store.editor.actions.rename('Legs 2.0');
  store.remove(t.id);
  await engine.settled();
  assert.deepEqual(store.live(), []);
  assert.equal(store.get(t.id)?.deleted, true);
  assert.equal(store.editor.getState().draft, null);
  assert.equal(pending().at(-1), 'delete_template');
  await make(store, 'Legs');
  store.restore(t.id);
  await engine.settled();
  assert.equal(store.get(t.id)?.template.name, 'Legs 2');
  assert.equal(store.get(t.id)?.deleted, false);
});

test('duplicate gets fresh ids and a free name', async () => {
  const { store } = setup();
  const t = await make(store, 'Push');
  const copy = store.get((await store.duplicate(t.id))!)!.template;
  assert.equal(copy.name, 'Push 2');
  assert.notEqual(copy.exercises[0]!.id, t.exercises[0]!.id);
  assert.notEqual(copy.exercises[0]!.sets[0]!.id, t.exercises[0]!.sets[0]!.id);
});

test('fromPlan names it free of clashes', async () => {
  const { store } = setup();
  await make(store, 'Morning');
  const t = store.get(await store.fromPlan({ exercises: [exercise('Row')] }, 'Morning'))!.template;
  assert.equal(t.name, 'Morning 2');
  assert.equal(t.exercises[0]!.exerciseId, 'cat-row');
});

test('editor: a draft left without changes is dropped, so a later change to the template shows next time', async () => {
  const { engine, store } = setup();
  const t = await make(store, 'Legs', [exercise('Squat')]);
  store.editor.actions.open(t.id);
  store.editor.actions.close();
  assert.equal(store.editor.getState().draft, null);
  await engine.run('add_template_set', { instanceId: t.exercises[0]!.id });
  store.editor.actions.open(t.id);
  assert.equal(store.editor.getState().draft!.exercises[0]!.sets.length, 4);
  assert.equal(store.editor.getState().dirty, false);
  // Nothing was changed, so nothing waits after a restart.
  store.editor.actions.close();
  assert.equal(setup(engine).store.editor.getState().draft, null);
});

test('live editor (ADR 0030): a clean draft reloads a change from elsewhere; one with changes waits unless forced', async () => {
  const { engine, store } = setup();
  const t = await make(store, 'Push');
  const a = store.editor.actions;
  a.open(t.id);
  const base = store.editor.getState().draft!.baseVersion;
  assert.ok(base, 'the draft remembers the stored version it copied');
  await engine.run('rename_template', { templateId: t.id, name: 'Push (agent)' });
  assert.equal(a.reload(), true);
  assert.equal(store.editor.getState().draft!.name, 'Push (agent)');
  assert.equal(store.editor.getState().draft!.baseVersion, store.get(t.id)!.version);
  assert.equal(store.editor.getState().dirty, false);
  // Changes here, then another change elsewhere: no reload without force.
  a.rename('Mine');
  await engine.run('rename_template', { templateId: t.id, name: 'Push v3' });
  assert.equal(a.reload(), false);
  assert.equal(store.editor.getState().draft!.name, 'Mine');
  assert.equal(a.reload(true), true);
  assert.equal(store.editor.getState().draft!.name, 'Push v3');
});

test('live editor: deleted elsewhere is not reloaded; saving the kept draft brings it back', async () => {
  const { engine, store } = setup();
  const t = await make(store, 'Legs');
  const a = store.editor.actions;
  a.open(t.id);
  a.rename('Legs B');
  await engine.run('delete_template', { templateId: t.id });
  assert.equal(a.reload(true), false);
  const r = await a.save();
  assert.ok(r.ok);
  assert.equal(store.get(t.id)?.deleted, false);
  assert.equal(store.get(t.id)?.template.name, 'Legs B');
});

test('editor: a save refused in part applies nothing, so the draft and its base stay as they were', async () => {
  const { engine, store, pending } = setup();
  const t = await make(store, 'Push', [exercise('Bench'), exercise('Squat')]);
  const a = store.editor.actions;
  a.open(t.id);
  a.rename('Push day');
  a.addSet(t.exercises[1]!.id);
  // Meanwhile the squat goes (an agent, another phone): adding its set is refused on the phone.
  await engine.run('remove_template_exercise', { instanceId: t.exercises[1]!.id });
  const before = pending();
  assert.deepEqual(await a.save(), { ok: false, reason: 'failed' });
  assert.equal(store.get(t.id)?.template.name, 'Push', 'the rename did not land on its own');
  assert.deepEqual(pending(), before, 'nothing queued');
  assert.equal(store.editor.getState().draft?.name, 'Push day', 'the draft is kept');
});
