// An editor's Save (build spec §6.6): the commands templateEdits / routineEdits / exerciseEdits send,
// applied to the stored base on the in-memory store, give exactly the draft; what changed elsewhere
// meanwhile and the draft didn't touch is left alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocksOf, tidySupersets, withSuperset, withoutSuperset } from '../supersets.ts';
import { randomUUID } from 'node:crypto';
import { CATALOGUE_ACCOUNT } from '../db/registry.ts';
import { MemDb, MemTx, runMem } from '../db/mem-tx.ts';
import type { TxActor } from '../db/tx.ts';
import { exerciseSchema, type CustomExercise } from '../exercises.ts';
import type { Routine } from '../routines.ts';
import type { Template } from '../templates.ts';
import type { WorkoutExercise, WorkoutSet } from '../workout.ts';
import { AGENT_SCOPES, commandByName } from './index.ts';
import { exerciseEdits, routineEdits, templateEdits, type Edit, type TemplateDraftContent } from './edits.ts';

const OWNER = '7d8f1a52-3c3e-4b8a-9a40-2f8f0c1d2e3f';
const APP: TxActor = { kind: 'app', id: '00000000-0000-4000-8000-0000000000c1', name: 'Swole app', scopes: AGENT_SCOPES };
const AGENT: TxActor = { kind: 'agent', id: 'claude', name: 'Claude', scopes: AGENT_SCOPES };
const CATALOG = [
  exerciseSchema.parse({ id: 'cat-bench', name: 'Bench', metrics: ['load', 'reps'], defaults: { reps: 8 } }),
  exerciseSchema.parse({ id: 'cat-row', name: 'Row', metrics: ['load', 'reps'] }),
  exerciseSchema.parse({ id: 'cat-squat', name: 'Squat', metrics: ['load', 'reps'] }),
  exerciseSchema.parse({ id: 'cat-pullup', name: 'Pull-up', metrics: ['added_load', 'reps'], bodyFraction: 1 }),
  exerciseSchema.parse({ id: 'cat-run', name: 'Run', metrics: ['distance', 'duration'] }),
];
const byId = new Map(CATALOG.map((e) => [e.id, e]));

function store() {
  const db = new MemDb();
  for (const e of CATALOG) db.seed('exercise', e, CATALOGUE_ACCOUNT, { catalog_rev: 1 });
  let clock = Date.parse('2026-12-14T10:00:00.000Z');
  const run = async (name: string, raw: object, actor: TxActor = APP) => {
    const cmd = commandByName(name)!;
    const input = actor.kind === 'agent' && 'idempotencyKey' in cmd.input.shape ? { ...raw, idempotencyKey: randomUUID() } : raw;
    clock += 1000;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (await runMem(db, cmd, input, { owner: OWNER, actor, now: new Date(clock).toISOString(), changeId: randomUUID() })).output as any;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const apply = async (edits: Edit[]): Promise<any> => {
    let out: unknown = null;
    for (const e of edits) out = await run(e.command, e.input);
    return out;
  };
  const read = <A extends 'template' | 'routine' | 'exercise'>(a: A, id: string) => new MemTx(db, OWNER, new Date(clock).toISOString(), randomUUID(), APP).aggregate(a, { id });
  return { db, run, apply, read };
}

/** A small deterministic PRNG, so a failing case can be replayed from its seed. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const content = (t: TemplateDraftContent) => ({
  name: t.name,
  note: t.note,
  // The superset each is in (by its members, as a template made anew names its own) and the order of its sets.
  supersets: blocksOf(t.exercises).flatMap((b) => (b.superset ? [{ members: b.exercises.map((e) => e.id), order: b.turns.map((x) => x.set.id) }] : [])),
  exercises: t.exercises.map((e) => ({
    id: e.id,
    exerciseId: e.exerciseId,
    note: e.note,
    display: e.display,
    sets: e.sets.map((s) => ({ id: s.id, type: s.type, values: s.values, restSec: s.restSec, note: s.note })),
  })),
});

const newSet = (e: Pick<WorkoutExercise, 'metrics'>, pick: () => number): WorkoutSet => ({
  id: randomUUID(),
  type: pick() < 0.2 ? 'warmup' : 'main',
  values: Object.fromEntries(e.metrics.filter(() => pick() < 0.8).map((m) => [m, Math.round(pick() * 100)])),
  restSec: pick() < 0.3 ? null : 60 + Math.round(pick() * 4) * 30,
  note: pick() < 0.2 ? 'easy' : '',
  doneAt: null,
  templateSetId: null,
  turn: null,
});
const newExercise = (id: string, pick: () => number): WorkoutExercise => {
  const x = byId.get(id)!;
  const e = { metrics: x.metrics };
  return {
    id: randomUUID(),
    exerciseId: id,
    name: x.name,
    metrics: [...x.metrics],
    setTypes: [...x.setTypes],
    display: pick() < 0.3 && x.metrics.includes('load') ? { load: 'lb' } : {},
    note: pick() < 0.3 ? 'slow' : '',
    templateExerciseId: null,
    supersetId: null,
    progression: null,
    sets: Array.from({ length: 1 + Math.floor(pick() * 3) }, () => newSet(e, pick)),
  };
};

/** The draft an editor might make of `t`: every kind of change the template editor offers, at random. */
function mutate(t: Template, pick: () => number): TemplateDraftContent {
  const ids = [...byId.keys()];
  const any = <T>(xs: readonly T[]) => xs[Math.floor(pick() * xs.length)]!;
  let exercises = structuredClone(t.exercises) as WorkoutExercise[];
  const steps = 1 + Math.floor(pick() * 6);
  let name = t.name;
  let note = t.note;
  for (let i = 0; i < steps; i++) {
    const r = pick();
    const e = exercises.length ? any(exercises) : null;
    if (pick() < 0.25 && exercises.length > 1) {
      // Puts some exercises in a superset, orders its sets, or splits it.
      const b = any(blocksOf(exercises));
      if (b.superset && pick() < 0.4) exercises = withoutSuperset(exercises, b.exercises[0]!.id, pick() < 0.5);
      else {
        const mates = b.superset ? b.exercises : [...new Set([any(exercises), any(exercises), any(exercises)])];
        if (mates.length > 1) {
          const setIds = mates.flatMap((x) => x.sets.map((s) => s.id));
          exercises = withSuperset(exercises, { id: b.superset ? b.key : randomUUID(), instanceIds: mates.map((x) => x.id), ...(pick() < 0.5 ? { setIds: setIds.sort(() => pick() - 0.5) } : {}), keepRests: pick() < 0.5 });
        }
      }
      continue;
    }
    if (r < 0.08) name = `${t.name} ${Math.floor(pick() * 9)}`;
    else if (r < 0.14) note = pick() < 0.5 ? '' : 'Heavy week';
    else if (r < 0.24 && e) exercises = exercises.filter((x) => x !== e);
    else if (r < 0.36 && exercises.length > 1) {
      const from = exercises.indexOf(e!);
      const [moved] = exercises.splice(from, 1);
      exercises.splice(Math.floor(pick() * (exercises.length + 1)), 0, moved!);
    } else if (r < 0.48) exercises.splice(Math.floor(pick() * (exercises.length + 1)), 0, newExercise(any(ids), pick));
    else if (r < 0.56 && e) {
      // A swap keeps the instance and its set ids; the editor then fills the new exercise's columns.
      const to = byId.get(any(ids.filter((x) => x !== e.exerciseId)))!;
      e.exerciseId = to.id;
      e.name = to.name;
      e.metrics = [...to.metrics];
      e.setTypes = [...to.setTypes];
      e.display = {};
      e.sets = e.sets.map((s) => ({ ...newSet(e, pick), id: s.id }));
    } else if (r < 0.64 && e) e.note = pick() < 0.5 ? '' : 'pause at the bottom';
    else if (r < 0.7 && e && e.metrics.includes('load')) e.display = e.display.load ? {} : { load: 'lb' };
    else if (r < 0.8 && e) e.sets.splice(Math.floor(pick() * (e.sets.length + 1)), 0, newSet(e, pick));
    else if (r < 0.88 && e && e.sets.length) e.sets.splice(Math.floor(pick() * e.sets.length), 1);
    else if (e && e.sets.length) {
      const s = any(e.sets);
      const m = any(e.metrics);
      const v = pick();
      if (v < 0.4) s.values = { ...s.values, [m]: Math.round(pick() * 200) };
      else if (v < 0.55) s.values = Object.fromEntries(Object.entries(s.values).filter(([k]) => k !== m));
      else if (v < 0.7) s.type = s.type === 'main' ? 'warmup' : 'main';
      else if (v < 0.85) s.restSec = s.restSec == null ? 90 : null;
      else s.note = s.note ? '' : 'felt good';
    }
  }
  return { name, note, exercises: tidySupersets(exercises) };
}

test('template edits applied to the base give the draft (random drafts)', async () => {
  for (let seed = 1; seed <= 120; seed++) {
    const pick = rng(seed);
    const s = store();
    const start = Array.from({ length: 1 + Math.floor(pick() * 4) }, () => newExercise([...byId.keys()][Math.floor(pick() * byId.size)]!, pick));
    const made = await s.apply(templateEdits('', null, { name: 'Push', note: '', exercises: start }));
    const base = (await s.read('template', made.template.id))!;
    const draft = mutate(base, pick);
    try {
      await s.apply(templateEdits(base.id, base, draft));
    } catch (e) {
      throw new Error(`seed ${seed}: ${(e as Error).message}\n${(e as Error).stack}\n${JSON.stringify(templateEdits(base.id, base, draft), null, 1)}`);
    }
    const after = (await s.read('template', base.id))!;
    assert.deepEqual(content(after), content(draft), `seed ${seed}`);
  }
});

test('a new template: one create_template with the whole draft', async () => {
  const s = store();
  const pick = rng(7);
  const draft: TemplateDraftContent = { name: 'Legs', note: 'Monday', exercises: [newExercise('cat-squat', pick), newExercise('cat-run', pick)] };
  const edits = templateEdits('', null, draft);
  assert.deepEqual(edits.map((e) => e.command), ['create_template']);
  const t = (await s.read('template', (await s.apply(edits)).template.id))!;
  const strip = (c: ReturnType<typeof content>) => ({ ...c, exercises: c.exercises.map(({ id: _i, sets, ...e }) => ({ ...e, sets: sets.map(({ id: _s, ...x }) => x) })) });
  assert.deepEqual(strip(content(t)), strip(content(draft)));
});

test("template Save leaves alone what an agent changed meanwhile that the draft didn't touch", async () => {
  const s = store();
  const pick = rng(3);
  const made = await s.apply(templateEdits('', null, { name: 'Push', note: '', exercises: [newExercise('cat-bench', pick), newExercise('cat-row', pick)] }));
  const base = (await s.read('template', made.template.id))!;
  // Editor: renames it and adds a set to the bench.
  const draft = structuredClone(content(base)) as unknown as TemplateDraftContent & { exercises: WorkoutExercise[] };
  draft.name = 'Push day';
  const bench = base.exercises[0]!;
  draft.exercises = structuredClone(base.exercises);
  draft.exercises[0]!.sets.push(newSet(bench, pick));
  // Meanwhile an agent puts a note on the row and a new exercise at the end.
  const read = (await s.run('get_template', { templateId: base.id }, AGENT)).template;
  await s.run('update_template', { templateId: base.id, version: read.version, exercises: [...base.exercises.map((e) => ({ id: e.id, exerciseId: e.exerciseId, sets: e.sets.map((x) => ({ id: x.id })), ...(e.exerciseId === 'cat-row' ? { note: 'Strap' } : {}) })), { exerciseId: 'cat-squat', sets: [{ values: { load: 100, reps: 5 } }] }] }, AGENT);
  await s.apply(templateEdits(base.id, base, draft));
  const after = (await s.read('template', base.id))!;
  assert.equal(after.name, 'Push day');
  assert.equal(after.exercises[0]!.sets.length, bench.sets.length + 1);
  assert.equal(after.exercises.find((e) => e.exerciseId === 'cat-row')!.note, 'Strap');
  assert.ok(after.exercises.some((e) => e.exerciseId === 'cat-squat'), "the agent's exercise stays");
});

test('a template deleted elsewhere and kept in the editor comes back first, renamed if its name was taken', async () => {
  const s = store();
  const pick = rng(5);
  const made = await s.apply(templateEdits('', null, { name: 'Push', note: '', exercises: [newExercise('cat-bench', pick)] }));
  const base = (await s.read('template', made.template.id))!;
  await s.run('delete_template', { templateId: base.id });
  await s.apply(templateEdits('', null, { name: 'Push', note: '', exercises: [newExercise('cat-row', pick)] }));
  const edits = templateEdits(base.id, base, { ...content(base), note: 'Mine' } as unknown as TemplateDraftContent, { restore: true });
  assert.deepEqual(edits.map((e) => e.command), ['restore_template', 'update_template_note']);
  await s.apply(edits);
  const after = (await s.read('template', base.id))!;
  assert.equal(after.name, 'Push 2');
  assert.equal(after.note, 'Mine');
});

const routine = (A: string, B: string): Routine => ({
  id: randomUUID(),
  name: 'Upper lower',
  note: '',
  schedule: { kind: 'weekly', days: { mon: A, thu: B } },
  missedPolicy: 'skip',
  startDate: '2026-12-21',
  endDate: null,
  timeZone: 'Asia/Kolkata',
  reminder: null,
  planFrom: null,
  history: [],
  endedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
});

test('routine edits send only the form fields that changed, and never what the handler keeps', async () => {
  const s = store();
  const A = (await s.run('create_template', { name: 'A', exercises: [] })).template.id;
  const B = (await s.run('create_template', { name: 'B', exercises: [] })).template.id;
  const draft = routine(A, B);
  const created = await s.apply(routineEdits('', null, { ...draft, history: [{ date: '2026-12-01', templateId: A, status: 'done' }] } as Routine));
  const base = (await s.read('routine', created.routine.id))!;
  assert.deepEqual(base.history, []);
  const next = { ...base, name: 'UL', reminder: { time: '07:00' } };
  const edits = routineEdits(base.id, base, next);
  assert.deepEqual(edits.map((e) => [e.command, Object.keys(e.input).sort()]), [['update_routine', ['name', 'reminder', 'routineId']]]);
  await s.apply(edits);
  const after = (await s.read('routine', base.id))!;
  assert.deepEqual([after.name, after.reminder, after.schedule], ['UL', { time: '07:00' }, base.schedule]);
  assert.deepEqual(routineEdits(base.id, after, after), [], 'no change, no command');
});

test('exercise edits: a new one is created whole; an edit sends the fields that changed', async () => {
  const s = store();
  const draft = exerciseSchema.parse({ id: randomUUID(), name: 'Landmine press', metrics: ['load', 'reps'], muscles: [{ slug: 'chest', share: 1 }], equipment: ['barbell'], categories: ['strength'] }) as CustomExercise;
  const made = await s.apply(exerciseEdits(null, draft));
  const base = (await s.read('exercise', made.exercise.id))! as CustomExercise;
  const next = { ...base, description: 'Elbows in', categories: ['strength', 'compound'] } as CustomExercise;
  const edits = exerciseEdits(base, next);
  assert.deepEqual(edits.map((e) => [e.command, Object.keys(e.input).sort()]), [['update_exercise', ['categories', 'description', 'exerciseId']]]);
  await s.apply(edits);
  const after = (await s.read('exercise', base.id))!;
  assert.deepEqual([after.description, after.categories], ['Elbows in', ['strength', 'compound']]);
  await s.run('delete_exercise', { exerciseId: base.id });
  await s.apply(exerciseEdits(after as CustomExercise, { ...(after as CustomExercise), name: 'Landmine' }, { restore: true }));
  const back = await s.run('get_exercise', { exerciseId: base.id }, AGENT);
  assert.equal(back.exercise.name, 'Landmine');
  assert.equal(back.exercise.deleted ?? false, false);
});

test('replace_workout_exercise keeps the instance, its set ids, links and rests; values start from the new exercise', async () => {
  const s = store();
  const w = await s.run('start_workout', { name: 'Now' });
  await s.run('add_workout_exercise', { workoutId: w.workoutId, exerciseId: 'cat-bench' });
  const before = (await new MemTx(s.db, OWNER, '2026-12-14T10:10:00.000Z', randomUUID(), APP).aggregate('workout', { id: w.workoutId }))!;
  const e = before.exercises[0]!;
  await s.run('update_workout_set', { setId: e.sets[0]!.id, restSec: 45, values: { load: 80 } });
  await s.run('replace_workout_exercise', { instanceId: e.id, exerciseId: 'cat-pullup' });
  const after = (await new MemTx(s.db, OWNER, '2026-12-14T10:20:00.000Z', randomUUID(), APP).aggregate('workout', { id: w.workoutId }))!;
  const x = after.exercises[0]!;
  assert.equal(x.id, e.id);
  assert.equal(x.exerciseId, 'cat-pullup');
  assert.deepEqual(x.metrics, ['added_load', 'reps']);
  assert.deepEqual(x.sets.map((z) => z.id), e.sets.map((z) => z.id));
  assert.equal(x.sets[0]!.restSec, 45);
  assert.equal(x.sets[0]!.values.load, undefined);
});
