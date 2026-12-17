import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { templateSchema, type Template, type TemplateExercise } from '@swole/shared';
import { testDb } from '../../../test/node-sqlite';
import { applyOwnRecords, pullOwn, setMeta } from '../../data/pull';
import { MIGRATIONS } from '../../data/local';
import { createTemplateStore } from './templates';

let clock = Date.parse('2026-12-14T10:00:00.000Z');
const tick = () => new Date((clock += 1000)).toISOString();

const exercise = (name: string, sets = 3): TemplateExercise => ({
  id: randomUUID(),
  exerciseId: `cat-${name.toLowerCase()}`,
  name,
  metrics: ['load', 'reps'],
  setTypes: ['main'],
  display: {},
  note: '',
  sets: Array.from({ length: sets }, () => ({ id: randomUUID(), type: 'main' as const, values: { load: 60, reps: 8 }, restSec: 90, note: '', doneAt: null })),
});

function setup(db = testDb()) {
  const kicks: number[] = [];
  const store = createTemplateStore(db, { uuid: randomUUID, kick: () => kicks.push(1), now: tick });
  const outbox = () => db.sql.getAllSync<{ entity: string; op: string; doc: string | null }>('SELECT entity, op, doc FROM outbox ORDER BY seq');
  return { db, store, kicks, outbox };
}

const make = (store: ReturnType<typeof setup>['store'], name: string, exercises = [exercise('Bench')]): Template => {
  store.editor.actions.open(null, { name, note: '', exercises });
  const r = store.editor.actions.save();
  assert.ok(r.ok, `saved ${name}`);
  return r.template;
};

test('editor: a new template saves, is listed, and is queued for sync', () => {
  const { store, kicks, outbox } = setup();
  const t = make(store, 'Push');
  assert.equal(templateSchema.parse(t).name, 'Push');
  assert.deepEqual(store.live().map((x) => x.name), ['Push']);
  assert.equal(store.editor.getState().draft, null);
  assert.deepEqual(outbox().map((o) => [o.entity, o.op]), [['template', 'upsert']]);
  assert.ok(kicks.length > 0);
});

test('editor: save refuses no name, no exercises, and a taken name (offering a free one)', () => {
  const { store } = setup();
  make(store, 'Push');
  const a = store.editor.actions;
  a.open(null);
  assert.deepEqual(a.save(), { ok: false, reason: 'no-name' });
  a.rename('Legs');
  assert.deepEqual(a.save(), { ok: false, reason: 'empty' });
  a.open(null, { name: 'Other', note: '', exercises: [exercise('Squat')] });
  a.rename('  push ');
  // Case and spaces don't make a new name; the offer keeps how they typed it.
  assert.deepEqual(a.save(), { ok: false, reason: 'name-taken', suggestion: 'push 2' });
  a.rename('Push 2');
  const r = a.save();
  assert.ok(r.ok && r.template.name === 'Push 2');
});

test('editor: renaming a template to its own name is not a clash, and edits keep ids', () => {
  const { store } = setup();
  const t = make(store, 'Push');
  const a = store.editor.actions;
  a.open(t.id);
  assert.equal(store.editor.getState().dirty, false);
  a.addSet(t.exercises[0]!.id);
  assert.equal(store.editor.getState().dirty, true);
  const r = a.save();
  assert.ok(r.ok);
  assert.equal(r.template.id, t.id);
  assert.equal(r.template.exercises[0]!.id, t.exercises[0]!.id);
  assert.equal(r.template.exercises[0]!.sets.length, 4);
  assert.equal(r.template.createdAt, t.createdAt);
});

test('editor: the draft survives a restart, and reopening the same template keeps it', () => {
  const db = testDb();
  const first = setup(db).store;
  const t = make(first, 'Pull');
  first.editor.actions.open(t.id);
  first.editor.actions.rename('Pull heavy');
  // Typing debounces the disk write; opening writes at once, so force the pending write.
  first.editor.actions.open(t.id);
  const again = setup(db).store;
  const d = again.editor.getState().draft;
  assert.ok(d);
  assert.equal(d.id, t.id);
});

test('delete keeps a tombstone with the document, closes the editor on it, and restore renames on a clash', () => {
  const { store, outbox } = setup();
  const t = make(store, 'Legs');
  store.editor.actions.open(t.id);
  store.editor.actions.rename('Legs 2.0');
  store.remove(t.id);
  assert.deepEqual(store.live(), []);
  assert.equal(store.get(t.id)?.deleted, true);
  assert.equal(store.editor.getState().draft, null);
  const del = outbox().at(-1)!;
  assert.equal(del.op, 'delete');
  assert.equal(JSON.parse(del.doc!).name, 'Legs');
  make(store, 'Legs');
  const back = store.restore(t.id);
  assert.equal(back?.name, 'Legs 2');
  assert.equal(store.get(t.id)?.deleted, false);
});

test('duplicate gets fresh ids and a free name; update rewrites from a plan', () => {
  const { store } = setup();
  const t = make(store, 'Push');
  const copy = store.duplicate(t.id)!;
  assert.equal(copy.name, 'Push 2');
  assert.notEqual(copy.exercises[0]!.id, t.exercises[0]!.id);
  assert.notEqual(copy.exercises[0]!.sets[0]!.id, t.exercises[0]!.sets[0]!.id);
  const plan = { exercises: [{ ...t.exercises[0]!, sets: t.exercises[0]!.sets.map((s) => ({ ...s, values: { load: 65, reps: 8 }, doneAt: tick() })) }] };
  const up = store.update(t.id, plan)!;
  assert.equal(up.exercises[0]!.sets[0]!.values.load, 65);
  assert.equal(up.exercises[0]!.sets[0]!.doneAt, null);
  store.remove(copy.id);
  assert.equal(store.update(copy.id, plan), null, 'a deleted template is not updated');
});

test('fromPlan names it free of clashes and keeps the plan ids (the workout links to it)', () => {
  const { store } = setup();
  make(store, 'Morning');
  const plan = { exercises: [exercise('Row')] };
  const t = store.fromPlan(plan, 'Morning');
  assert.equal(t.name, 'Morning 2');
  assert.equal(t.exercises[0]!.id, plan.exercises[0]!.id);
});

test('pull: a template from another device lands, an older one never overwrites a newer local edit', () => {
  const { db, store } = setup();
  const t = make(store, 'Push');
  const older = { ...t, name: 'Old', updatedAt: '2020-01-01T00:00:00.000Z' };
  applyOwnRecords(db, [{ entity: 'template', id: t.id, doc: older, updatedAt: older.updatedAt, deleted: false, by: null }], 'c1', () => {});
  assert.equal(store.get(t.id)?.template.name, 'Push');
  const other = { ...t, id: randomUUID(), name: 'From tablet', updatedAt: tick() };
  applyOwnRecords(db, [{ entity: 'template', id: other.id, doc: other, updatedAt: other.updatedAt, deleted: false, by: null }], 'c2', () => {});
  assert.deepEqual(store.live().map((x) => x.name).sort(), ['From tablet', 'Push']);
  const gone = { ...other, updatedAt: tick() };
  applyOwnRecords(db, [{ entity: 'template', id: other.id, doc: gone, updatedAt: gone.updatedAt, deleted: true, by: null }], 'c3', () => {});
  assert.equal(store.get(other.id)?.deleted, true);
});

test('editor: a draft left without changes is dropped, so a later update to the template shows next time', () => {
  const db = testDb();
  const { store } = setup(db);
  const t = make(store, 'Legs', [exercise('Squat')]);
  store.editor.actions.open(t.id);
  store.editor.actions.close();
  assert.equal(store.editor.getState().draft, null);
  // After a workout, "Update Legs" adds a set.
  const plan = { exercises: [{ ...t.exercises[0]!, sets: [...t.exercises[0]!.sets, { ...t.exercises[0]!.sets[0]!, id: randomUUID() }] }] };
  store.update(t.id, plan);
  store.editor.actions.open(t.id);
  assert.equal(store.editor.getState().draft!.exercises[0]!.sets.length, 4);
  assert.equal(store.editor.getState().dirty, false);
  // Nothing was changed, so nothing waits after a restart.
  store.editor.actions.close();
  assert.equal(setup(db).store.editor.getState().draft, null);
});

test('live editor (ADR 0030): a clean draft reloads a change from elsewhere; one with changes waits unless forced', () => {
  const { db, store } = setup();
  const t = make(store, 'Push');
  const a = store.editor.actions;
  a.open(t.id);
  const base = store.editor.getState().draft!.baseVersion;
  assert.ok(base, 'the draft remembers the stored version it copied');
  // An agent renames it.
  const agent = { ...t, name: 'Push (agent)', updatedAt: tick() };
  applyOwnRecords(db, [{ entity: 'template', id: t.id, doc: agent, updatedAt: agent.updatedAt, deleted: false, by: null }], 'c1', () => {});
  assert.equal(a.reload(), true);
  assert.equal(store.editor.getState().draft!.name, 'Push (agent)');
  assert.equal(store.editor.getState().draft!.baseVersion, agent.updatedAt);
  assert.equal(store.editor.getState().dirty, false);
  // Changes here, then another change elsewhere: no reload without force.
  a.rename('Mine');
  const again = { ...agent, name: 'Push v3', updatedAt: tick() };
  applyOwnRecords(db, [{ entity: 'template', id: t.id, doc: again, updatedAt: again.updatedAt, deleted: false, by: null }], 'c2', () => {});
  assert.equal(a.reload(), false);
  assert.equal(store.editor.getState().draft!.name, 'Mine');
  assert.equal(a.reload(true), true);
  assert.equal(store.editor.getState().draft!.name, 'Push v3');
});

test('live editor: deleted elsewhere is not reloaded; saving the kept draft brings it back', () => {
  const { db, store } = setup();
  const t = make(store, 'Legs');
  const a = store.editor.actions;
  a.open(t.id);
  a.rename('Legs B');
  const gone = { ...t, updatedAt: tick() };
  applyOwnRecords(db, [{ entity: 'template', id: t.id, doc: gone, updatedAt: gone.updatedAt, deleted: true, by: null }], 'c1', () => {});
  assert.equal(a.reload(true), false);
  const r = a.save();
  assert.ok(r.ok);
  assert.equal(store.get(t.id)?.deleted, false);
  assert.equal(store.get(t.id)?.template.name, 'Legs B');
});

test('pull: the echo of the phone\'s own push (same stamp) changes nothing', () => {
  const { db, store } = setup();
  const t = make(store, 'Pull');
  const changed = applyOwnRecords(db, [{ entity: 'template', id: t.id, doc: { ...t, name: 'Echo' }, updatedAt: t.updatedAt, deleted: false, by: null }], 'c1', () => {});
  assert.equal(store.get(t.id)?.template.name, 'Pull');
  assert.ok(!changed.includes('templates'), 'editors see no change');
});

test('pull: a template this app cannot read fails the pull and keeps nothing of the page', () => {
  const { db, store } = setup();
  const t = make(store, 'Push');
  const ok = { ...t, id: randomUUID(), name: 'Fine', updatedAt: tick() };
  const bad = { ...t, id: randomUUID(), name: '', updatedAt: tick() };
  assert.throws(() =>
    applyOwnRecords(
      db,
      [
        { entity: 'template', id: ok.id, doc: ok, updatedAt: ok.updatedAt, deleted: false, by: null },
        { entity: 'template', id: bad.id, doc: bad, updatedAt: bad.updatedAt, deleted: false, by: null },
      ],
      'c9',
      () => {},
    ),
  );
  assert.equal(store.get(ok.id), null, 'the page rolled back');
  assert.notEqual(db.sql.getFirstSync<{ value: string }>("SELECT value FROM meta WHERE key = 'pull_cursor'")?.value, 'c9');
  // A record whose id doesn't match its document is refused the same way.
  assert.throws(() => applyOwnRecords(db, [{ entity: 'template', id: randomUUID(), doc: ok, updatedAt: ok.updatedAt, deleted: false, by: null }], 'c10', () => {}));
});

test('editor: a draft kept by an older app takes the stored version; a draft that is not one throws', () => {
  const { db, store } = setup();
  const t = make(store, 'Push');
  const stored = db.sql.getFirstSync<{ t: string }>('SELECT updated_at AS t FROM templates WHERE id = ?', t.id)!.t;
  const old = { id: t.id, name: 'Push edited', note: '', exercises: t.exercises, createdAt: t.createdAt, isNew: false };
  setMeta(db, 'template_draft', JSON.stringify(old));
  db.sql.execSync(MIGRATIONS.at(-1)!);
  const restored = setup(db).store.editor.getState().draft;
  assert.equal(restored?.baseVersion, stored);
  assert.equal(restored?.name, 'Push edited');
  setMeta(db, 'template_draft', JSON.stringify({ ...old, isNew: true }));
  db.sql.execSync(MIGRATIONS.at(-1)!);
  assert.equal(setup(db).store.editor.getState().draft?.baseVersion, null, 'a template never saved has no version');
  setMeta(db, 'template_draft', JSON.stringify({ ...old, id: 'tpl-gone' }));
  db.sql.execSync(MIGRATIONS.at(-1)!);
  const gone = setup(db).store.editor.getState().draft;
  assert.deepEqual([gone?.isNew, gone?.baseVersion], [true, null], 'a saved template this phone no longer has is new again');
  store.remove(t.id);
  setMeta(db, 'template_draft', JSON.stringify(old));
  db.sql.execSync(MIGRATIONS.at(-1)!);
  const tomb = setup(db).store.editor.getState().draft;
  assert.deepEqual([tomb?.isNew, tomb?.baseVersion], [true, null], 'one it holds only as deleted is new again too');
  setMeta(db, 'template_draft', JSON.stringify({ id: t.id, name: 'Broken' }));
  assert.throws(() => setup(db));
});

test('pull: a first pull shows no agent effects, later ones do; a first pull ends only once caught up', async () => {
  const { db, store } = setup();
  const t = make(store, 'Push');
  const version = (n: number) => `2027-01-01T00:${String(n).padStart(2, '0')}:00.000Z`;
  const page = (n: number, more: boolean) => ({
    records: [{ entity: 'template' as const, id: t.id, doc: { ...t, name: `Push ${n}`, updatedAt: version(n) }, updatedAt: version(n), deleted: false, by: 'Claude' }],
    cursor: `c${n}`,
    more,
  });
  const heard: string[] = [];
  const quiet: string[] = [];
  // Every stored version reaches it (a first pull's ones quiet, to end any "is editing").
  const onApplied = (r: { doc: unknown }, _before: unknown, q: boolean) => (q ? quiet : heard).push((r.doc as Template).name);
  // An empty account: the server has nothing, keeps no cursor, and the first pull is still done.
  const empty = testDb();
  await pullOwn(empty, async () => ({ records: [], cursor: null, more: false }), onApplied);
  assert.equal(empty.sql.getFirstSync<{ value: string }>("SELECT value FROM meta WHERE key = 'first_pull_done'")?.value, '1');
  // A first pull longer than one run (50 pages): the second run is still a first pull.
  let n = 0;
  await pullOwn(db, async () => page(++n, true), onApplied);
  assert.equal(n, 50);
  await pullOwn(db, async () => page(++n, n < 52), onApplied);
  assert.deepEqual(heard, [], 'old versions brought by a first pull show nothing');
  assert.equal(quiet.length, 52, 'each still reaches the effects, as quiet');
  await pullOwn(db, async () => page(++n, false), onApplied);
  assert.deepEqual(heard, ['Push 53'], 'after it, an agent version shows, as stored');
});
