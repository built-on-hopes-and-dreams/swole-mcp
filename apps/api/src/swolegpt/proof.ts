/** What the import's tests ask of a conversion: that Swole takes it, and that nothing of the old account is lost unsaid. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as alike } from 'node:util';
import { AGGREGATES, SCHEMA, WRITE, customExerciseSchema, exerciseFromCatalogSource, progressionSchema, routineProblem, routineSchema, templateSchema, workoutSchema, type AggregateName, type CatalogSourceRow, type Workout } from '@swole/shared';
import type { z } from 'zod';
import { RULES, plainName, type Change, type Setting, type Target } from './common.js';
import { convert, type Converted } from './convert.js';
import { NUTRIENT_NAMES, OUTCOMES, type OldAccount, type OldExercise, type OldFoodEntry, type OldMeal, type OldNutrient, type OldRoutine, type OldTemplate, type OldWeight, type OldWorkout } from './input.js';
import { NOW } from './sample.js';

const rows = (JSON.parse(readFileSync(new URL('../../../../data/exercises/exercises.json', import.meta.url), 'utf8')) as { exercises: CatalogSourceRow[] }).exercises;
export const catalogue = new Map(rows.map((x) => [x.id, exerciseFromCatalogSource(x)]));
const names = new Map<string, string[]>();
for (const e of catalogue.values()) for (const n of new Set([e.name, ...e.aliases].map(plainName))) names.set(n, [...(names.get(n) ?? []), e.id]);
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OWNER = uuid(1);
const KNOWN = { id: 'f-known-1', revision: 2, name: 'Curd', values: { protein_g: 10 } };

export const settingIn = (timeZone: string, more: Partial<Setting> = {}): Setting => ({
  owner: OWNER,
  timeZone,
  now: NOW,
  exercise: (id) => catalogue.get(id) ?? null,
  exercisesNamed: (n) => names.get(n) ?? [],
  food: (id) => (id === 'known:1' ? KNOWN : null),
  already: new Map(),
  meals: { breakfast: { id: uuid(11), usualTime: '08:00' }, lunch: { id: uuid(12), usualTime: null }, dinner: { id: uuid(13), usualTime: '23:59' }, snacks: { id: uuid(14), usualTime: '00:00' } },
  weightSource: uuid(20),
  weighIns: [],
  templateNames: ['Push', 'push 2'],
  ...more,
});
export const setting = settingIn('Asia/Kolkata');

export const made = (a: unknown, to = setting): Converted => {
  const c = convert(a, to);
  if (!c.ok) assert.fail(JSON.stringify(c.problems.slice(0, 3)));
  return c.made;
};

export const LISTS = { exercises: 'exercise', templates: 'template', routines: 'routine', workouts: 'workout', foods: 'food', entries: 'food_entry', weights: 'body_measurement' } as const satisfies Partial<Record<keyof Converted, AggregateName>>;

/** Swole takes it: its schemas, every CHECK of every table, no key twice, and every link points at something. */
export function fits(m: Converted, already: Setting['already'] = new Map(), now = NOW) {
  const is = (s: z.ZodType, x: unknown) => assert.deepEqual(s.parse(x), x);
  m.workouts.forEach((x) => is(workoutSchema, x));
  m.templates.forEach((x) => is(templateSchema, x));
  m.exercises.forEach((x) => is(customExerciseSchema, x));
  m.routines.forEach((x) => (is(routineSchema, x), assert.equal(routineProblem(x), null)));
  m.offers.forEach((o) => o.rule && is(progressionSchema, o.rule));

  const keys = new Map<string, Set<string>>();
  for (const [k, aggregate] of Object.entries(LISTS) as [keyof typeof LISTS, AggregateName][])
    for (const x of m[k])
      for (const [table, written] of Object.entries(AGGREGATES[aggregate].toRows(OWNER, x as never, {})))
        for (const row of written) {
          const ok = WRITE[table as keyof typeof WRITE].safeParse(row);
          if (!ok.success) assert.fail(`${table}: ${ok.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')} in ${JSON.stringify(row).slice(0, 400)}`);
          const seen = keys.get(table) ?? keys.set(table, new Set()).get(table)!;
          const key = JSON.stringify(SCHEMA[table as keyof typeof SCHEMA].primaryKey.map((c) => row[c]));
          assert.ok(!seen.has(key), `${table} has ${key} twice`);
          seen.add(key);
        }

  const ids = (xs: readonly { id: string }[]) => new Set([...xs.map((x) => x.id), ...already.keys()]);
  const own = ids(m.exercises);
  const templates = ids(m.templates);
  const routines = ids(m.routines);
  const foods = ids(m.foods);
  // Only one of this very import: another may be gone, or be deleted later.
  const weights = new Set(m.weights.map((w) => w.id));
  for (const e of [...m.workouts, ...m.templates].flatMap((x) => x.exercises)) {
    assert.ok(own.has(e.exerciseId) || catalogue.has(e.exerciseId));
    for (const s of e.sets) assert.ok(e.setTypes.includes(s.type) && Object.keys(s.values).every((v) => e.metrics.includes(v as never)));
  }
  for (const w of m.workouts) {
    assert.ok(w.templateId === null || templates.has(w.templateId));
    assert.ok(w.scheduled === null || routines.has(w.scheduled.routineId));
    assert.ok(w.bodyMassWeighInId === null || weights.has(w.bodyMassWeighInId));
    assert.ok(w.exercises.length > 0);
    // What the database's triggers ask: a set is done within its workout.
    for (const s of w.exercises.flatMap((e) => e.sets)) assert.ok(s.doneAt && Date.parse(s.doneAt) >= Date.parse(w.startedAt) && Date.parse(s.doneAt) <= Date.parse(w.endedAt!));
    assert.ok(Date.parse(w.endedAt!) <= now);
  }
  for (const r of m.routines) for (const t of [...(r.schedule.kind === 'weekly' ? Object.values(r.schedule.days) : r.schedule.sequence), ...r.history.map((h) => h.templateId)]) assert.ok(templates.has(t!));
  for (const e of m.entries) assert.ok(e.food && (foods.has(e.food.id) || e.food.id === 'f-known-1') && Date.parse(e.at) <= now);
  for (const x of m.exercises) if (x.muscles.length) assert.ok(Math.abs(x.muscles.reduce((a, b) => a + b.share, 0) - 1) < 1e-9);
  for (const a of m.archived) assert.ok(own.has(a) || templates.has(a));
}

/** What an earlier import left in Swole, as the next one is told of it. */
export const leftBy = (m: Converted): Map<string, Target | null> => new Map(Object.keys(LISTS).flatMap((k) => m[k as keyof typeof LISTS].map((x): [string, Target | null] => [x.id, k === 'exercises' ? (x as unknown as Target) : null])));

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
const isSaved = <T extends object>(x: T): x is Exclude<T, { draft: true }> => !('draft' in x);

/**
 * Nothing goes missing unsaid: every value of the old account is in Swole or on the list of changes. It compares the two
 * accounts, and uses none of the converter's rules.
 */
export function accountedFor(a: OldAccount, m: Converted) {
  const changes = new Map<string, Change[]>();
  for (const c of m.changes) {
    assert.ok(c.rule in RULES);
    const key = `${c.kind} ${c.id}`;
    (changes.get(key) ?? changes.set(key, []).get(key)!).push(c);
  }
  /** What one old record became, and whether a place in it is on the list. */
  const of = <T>(kind: Change['kind'], old: { id: string }, list: readonly (T & { id: string })[]) => {
    const said = changes.get(`${kind} ${old.id}`) ?? [];
    const id = m.origins.find((o) => o.kind === kind && o.oldId === old.id)?.id;
    const now = list.find((x) => x.id === id) ?? null;
    if (!now) assert.ok(said.some((c) => c.now === null && alike(c.was, old)), `${kind} ${old.id} is gone, and the list doesn't hold it whole`);
    const same = (where: string, was: unknown, is: unknown) => was === is || assert.ok(said.some((c) => c.where === where), `${kind} ${old.id}, ${where}: ${JSON.stringify(was)} became ${JSON.stringify(is)} unsaid`);
    return { now, said, same };
  };
  const keptBack = (old: object, outcomes: Readonly<Record<string, string>>, said: readonly Change[]) => {
    for (const [field, v] of Object.entries(old)) if (v != null && outcomes[field]!.startsWith('stays')) assert.ok(said.some((c) => c.where === field && alike(c.was, v)), `${field} stays behind unsaid`);
  };
  /** Each number of a set is in a column or, in words, in its note. */
  const numbers = (was: Record<string, number | null>, set: { values: object; note: string }, where: string, said: readonly Change[]) => {
    const words = said.filter((c) => c.rule === 'number-in-note' && c.where === where).map((c) => String(c.now));
    const inColumns = Object.values(set.values) as number[];
    const old = Object.values(was).filter((v) => v != null);
    assert.equal(inColumns.length + words.length, old.length, `${where}: each number is in a column or in the note`);
    for (const v of old) assert.ok(inColumns.includes(v) || words.some((t) => t.includes(String(v))), `${where}: ${v} is kept`);
    for (const t of words) assert.ok(set.note.includes(t) || said.some((c) => c.where === `${where}.note`));
  };
  const at = (iso: string) => Date.parse(iso);

  for (const w of a.workouts.filter(isSaved) as OldWorkout[]) {
    const { now, said, same } = of<Workout>('workout', w, m.workouts);
    if (!now) continue;
    assert.equal(at(now.startedAt), Math.floor(w.startedAt));
    same('title', w.title, now.name);
    same('notes', w.notes ?? '', now.note);
    same('endedAt', w.endedAt == null ? null : Math.floor(w.endedAt), at(now.endedAt!));
    same('templateId', w.templateId ? m.origins.find((o) => o.kind === 'template' && o.oldId === w.templateId)?.id : null, now.templateId);
    same('scheduled', w.scheduled ? JSON.stringify([m.origins.find((o) => o.kind === 'routine' && o.oldId === w.scheduled!.routineId)?.id, w.scheduled.occurrence]) : null, now.scheduled && JSON.stringify([now.scheduled.routineId, now.scheduled.occurrence]));
    let n = 0;
    w.exercises.forEach((e, i) => {
      const where = `exercises.${i}`;
      const ticked = e.sets.filter((s) => s.completed);
      if (!ticked.length) return assert.ok(said.some((c) => c.where === where && alike(c.was, e)));
      const x = now.exercises[n++]!;
      const exercise = catalogue.get(x.exerciseId) ?? m.exercises.find((o) => o.id === x.exerciseId)!;
      if (e.catalogExerciseId) {
        const meant = catalogue.has(e.catalogExerciseId) ? e.catalogExerciseId : m.origins.find((o) => o.kind === 'exercise' && o.oldId === e.catalogExerciseId)?.id;
        same(where, meant, x.exerciseId);
      } else assert.ok(said.some((c) => c.where === where));
      same(`${where}.name`, e.name, x.name);
      same(`${where}.note`, e.note ?? '', x.note);
      same(`${where}.loadFraction`, e.loadFraction ?? 0, exercise.bodyFraction);
      for (const [kind, unit] of Object.entries(e.units ?? {})) if (unit != null) same(`${where}.units.${kind}`, true, Object.values(x.display).includes(unit));
      if (e.progression) same(`${where}.progression`, e.progression, x.progression);
      assert.equal(x.sets.length, ticked.length);
      e.sets.forEach((s, j) => {
        const here = `${where}.sets.${j}`;
        if (!s.completed) return assert.ok(said.some((c) => c.where === here && alike(c.was, s)));
        const set = x.sets[ticked.indexOf(s)]!;
        assert.equal(set.type, s.typeId);
        numbers(s.values, set, here, said);
        same(`${here}.note`, true, set.note.endsWith(s.note ?? ''));
        same(`${here}.completedAt`, s.completedAt == null ? null : Math.floor(s.completedAt), at(set.doneAt!));
        same(`${here}.restSeconds`, s.restSeconds ?? e.restSeconds ?? null, set.restSec);
        if (s.bodyMassKg != null) same(`${here}.bodyMassKg`, s.bodyMassKg, now.bodyMassKg);
      });
    });
    assert.equal(now.exercises.length, n);
  }

  for (const t of a.templates.filter(isSaved) as OldTemplate[]) {
    const { now, said, same } = of('template', t, m.templates);
    assert.ok(now, 'a template always moves');
    same('updatedAt', Math.floor(t.updatedAt), at(now.updatedAt));
    same('title', t.title, now.name);
    keptBack(t, OUTCOMES.template, said);
    assert.equal(now.exercises.length, t.exercises.length);
    t.exercises.forEach((e, i) => {
      const x = now.exercises[i]!;
      const where = `exercises.${i}`;
      if ('name' in e || 'unresolved' in e) same(`${where}.name`, 'name' in e ? e.name : e.unresolved.name, x.name);
      assert.equal(x.sets.length, e.sets.length);
      if (!e.sets.length && e.restSeconds != null) assert.ok(said.some((c) => c.where === `${where}.restSeconds`));
      if ('progression' in e && e.progression) assert.ok(m.offers.some((o) => o.templateId === t.id && alike(o.was, e.progression) && o.exerciseId === x.exerciseId));
      e.sets.forEach((s, j) => {
        assert.equal(x.sets[j]!.type, s.typeId);
        numbers(s.values, x.sets[j]!, `${where}.sets.${j}`, said);
        same(`${where}.sets.${j}.restSeconds`, s.restSeconds ?? e.restSeconds ?? null, x.sets[j]!.restSec);
      });
    });
  }

  const template = (old: string) => m.origins.find((o) => o.kind === 'template' && o.oldId === old)?.id;
  for (const r of a.routines.filter(isSaved) as OldRoutine[]) {
    const { now, same } = of('routine', r, m.routines);
    if (!now) continue;
    same('updatedAt', Math.floor(r.updatedAt), at(now.updatedAt));
    same('title', r.title, now.name);
    same('endDate', `${r.endDate} ${r.missedPolicy}`, `${now.endDate} ${now.missedPolicy}`);
    same('timeZone', r.timeZone, now.timeZone);
    assert.deepEqual([now.startDate, now.planFrom, now.reminder], [r.startDate, r.planFrom ?? null, r.reminder ?? null]);
    const days = r.schedule.kind === 'weekly' ? Object.entries(r.schedule.days).filter(([, t]) => t != null) : r.schedule.sequence.map((t, i) => [String(i), t]);
    const nowDays = now.schedule.kind === 'weekly' ? Object.entries(now.schedule.days) : now.schedule.sequence.map((t, i) => [String(i), t]);
    assert.deepEqual(nowDays.map(([d]) => d), days.map(([d]) => d));
    days.forEach(([d, old], i) => same(`schedule.${r.schedule.kind === 'weekly' ? 'days' : 'sequence'}.${d}`, template(old!), nowDays[i]![1]));
    if (r.schedule.kind === 'rotation') assert.deepEqual((now.schedule as { days: string[] }).days, [...new Set(r.schedule.trainingDays)]);
    const past = r.history ?? [];
    same('history', past.length, now.history.length);
    if (past.length === now.history.length) past.forEach((h, i) => (assert.deepEqual([now.history[i]!.date, now.history[i]!.status], [h.date, h.status]), same(`history.${i}`, template(h.templateId), now.history[i]!.templateId)));
  }

  for (const e of a.exercises.filter(isSaved) as OldExercise[]) {
    const { now, said, same } = of('exercise', e, m.exercises);
    assert.ok(now, 'an own exercise always moves');
    same('updatedAt', e.updatedAt == null ? null : Math.floor(e.updatedAt), at(now.updatedAt));
    keptBack(e, OUTCOMES.exercise, said);
    same('name', e.name, now.name);
    for (const n of e.aliases ?? []) same('aliases', true, now.aliases.includes(n));
    assert.deepEqual([now.bodyFraction, now.movementPattern], [e.loadFraction ?? 0, e.movementPattern]);
    for (const c of e.categories) same('categories', true, now.categories.includes(c as never));
    for (const q of e.equipment) same('equipment', true, now.equipment.includes(q as never));
    same('defaultSetCount', e.defaultSetCount, now.defaultSetCount);
    same('description', e.description ?? '', now.description);
    const usual = Object.entries(e.defaultValues ?? {}).filter(([, v]) => v != null);
    assert.equal(Object.keys(now.defaults).length + said.filter((c) => c.rule === 'usual-value-left').length, usual.length);
    for (const [k, v] of usual) same(`defaultValues.${k}`, true, Object.values(now.defaults).includes(v!));
    assert.ok(e.metrics.length === 0 || now.metrics.length + said.filter((c) => c.rule === 'column-left').length >= new Set(e.metrics.map((c) => c.key)).size);
  }

  /** Old values per 100 g against Swole's: the same number for each, energy in joules. */
  const nutrients = (old: Partial<Record<OldNutrient, number | null>>, now: Readonly<Record<string, number | null | undefined>>, said: readonly Change[]) => {
    const kept = Object.entries(old).filter(([k, v]) => v != null && k !== 'ash_g') as [OldNutrient, number][];
    assert.equal(Object.values(now).filter((v) => v != null).length, kept.length);
    for (const [k, v] of kept) assert.ok(near(now[NUTRIENT_NAMES[k]!]!, k === 'energy_kcal' ? v * 4184 : v), `${k}: ${v} became ${now[NUTRIENT_NAMES[k]!]}`);
    if (old.ash_g != null) assert.ok(said.some((c) => c.rule === 'ash'));
  };
  for (const x of a.meals.filter(isSaved) as OldMeal[]) {
    const { now, said, same } = of('meal', x, m.foods);
    assert.ok(now, 'an own meal always moves');
    same('updatedAt', Math.floor(x.updatedAt), at(now.updatedAt!));
    keptBack(x, OUTCOMES.meal, said);
    same('name', x.name, now.current.name);
    assert.deepEqual([now.current.basisAmount, now.current.basisUnit], [100, 'g']);
    nutrients(x.nutrientsPer100g, now.current.values, said);
    assert.deepEqual(now.portions.map((p) => p.basisAmount), (x.measures ?? []).map((p) => p.grams));
    x.measures?.forEach((p, i) => same(`measures.${i}.label`, p.label, now.portions[i]!.label));
  }
  for (const e of a.foodLog.filter(isSaved) as OldFoodEntry[]) {
    const { now, said, same } = of('food entry', e, m.entries);
    if (!now) continue;
    const food = now.food!.id === KNOWN.id ? KNOWN : m.foods.find((f) => f.id === now.food!.id)!.current;
    same('food.name', e.food.name, food.name);
    nutrients(e.nutrientsPer100g, food.values, said);
    const eaten = now.quantity * (now.portion?.basisAmount ?? 1);
    if (!near(eaten, e.grams)) (assert.ok(Math.abs(eaten - e.grams) <= 0.0101), same('grams', e.grams, eaten));
    assert.equal(now.portion === null, e.portion == null);
    if (e.portion) (assert.equal(now.quantity, e.portion.quantity), same('portion.label', e.portion.label, now.portion!.label));
    same('loggedAt', e.loggedAt, at(now.at));
  }
  for (const w of a.weights.filter(isSaved) as OldWeight[]) {
    const { now } = of('weight', w, m.weights);
    if (now) assert.deepEqual([now.value, at(now.at), now.kind], [w.value, Math.floor(w.recordedAt), 'weight']);
  }
  for (const [list, kind] of [['workouts', 'workout'], ['templates', 'template'], ['routines', 'routine'], ['exercises', 'exercise'], ['foodLog', 'food entry'], ['meals', 'meal'], ['weights', 'weight']] as const)
    for (const d of a[list]) if (!isSaved(d)) assert.ok(changes.get(`${kind} ${d.id}`)?.some((c) => c.rule === 'draft'));
}
