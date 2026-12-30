/** Old workouts, templates and routines as Swole's (docs/features/swolegpt-import.md). */
import {
  ROTATION_STEPS_MAX,
  WORKOUT_MAX_MS,
  isTimeZone,
  offsetAt,
  uniqueTemplateName,
  type BodyMeasurement,
  type MetricId,
  type Progression,
  type ProgressionStep,
  type Routine,
  type Template,
  type TemplateExercise,
  type Workout,
  type WorkoutExercise,
  type WorkoutSet,
} from '@swole/shared';
import { nameOf, readable, restOf, textOf, type Note, type Run, type Target } from './common.js';
import { columnOf, columnsOf, mentionInTemplate, mentionInWorkout, numbersOf, offered, saved, type Exercises } from './exercises.js';
import type { OldAccount, OldRoutine, OldRule, OldTemplate, OldTemplateExercise, OldWorkout, OldWorkoutExercise } from './input.js';
import { LISTED_COLUMNS, MEASURED_KINDS, type MeasuredKind } from './vocabulary.js';

const NOTE_MOST = { workout: 4000, exercise: 2000, set: 500 };
const HISTORY_MOST = 3000;

/** The numbers Swole has no column for, then what the person wrote. */
function noteOf(words: readonly string[], own: string | null | undefined, note: Note, where: string): string {
  for (const w of words) note('number-in-note', where, w, w);
  const wrote = own ?? '';
  return textOf(words.length ? [words.join(', '), wrote].filter((x) => x !== '').join('. ') : wrote, NOTE_MOST.set, note, `${where}.note`);
}

function displayOf(units: OldWorkoutExercise['units'], e: Target, metrics: readonly MetricId[], note: Note, where: string): WorkoutExercise['display'] {
  const out: WorkoutExercise['display'] = {};
  for (const [kind, unit] of Object.entries(units ?? {}) as [MeasuredKind, string | null][]) {
    if (unit == null) continue;
    const column = columnOf(kind, e);
    if (column && metrics.includes(column) && (MEASURED_KINDS[kind].units as readonly string[]).includes(unit)) out[column] = unit;
    else note('unit-left', `${where}.units.${kind}`, unit, null);
  }
  return out;
}

/** What the old rule did, in Swole's word for it. */
function stepOf(e: OldWorkoutExercise): ProgressionStep | null {
  const p = e.progression;
  if (!p) return null;
  switch (p.outcome) {
    case 'deload':
      return 'lighter';
    case 'hold':
      return 'same';
    case 'increase': {
      const heavier = e.metrics.some(({ key, kind }) => kind === 'weight' && (p.to[key] ?? 0) > (p.from[key] ?? 0));
      return heavier ? 'heavier' : 'more';
    }
    default:
      return p.outcome satisfies never;
  }
}

// ── workouts ──────────────────────────────────────────────────────────────────

/** When it ended: its own end if that is within a day of its start, else its last set ticked in that day, else its start. */
function endOf(w: OldWorkout, run: Run, note: Note): number {
  const latest = Math.min(w.startedAt + WORKOUT_MAX_MS, run.to.now);
  const fits = (at: number | null | undefined): at is number => at != null && at >= w.startedAt && at <= latest;
  if (fits(w.endedAt)) return w.endedAt;
  const ticked = w.exercises.flatMap((e) => e.sets.filter((s) => s.completed && fits(s.completedAt)).map((s) => s.completedAt!));
  const end = ticked.reduce((a, b) => Math.max(a, b), w.startedAt);
  note('workout-end', 'endedAt', w.endedAt ?? null, run.iso(end));
  return end;
}

export function workoutsOf(run: Run, account: OldAccount, exercises: Exercises, links: { templates: ReadonlyMap<string, string>; routines: ReadonlyMap<string, string> }, weights: readonly BodyMeasurement[]): Workout[] {
  return saved(account.workouts).flatMap((w): Workout[] => {
    const note = run.on('workout', w.id);
    if (!run.past(w.startedAt)) return note('workout-date', 'startedAt', w.startedAt, null), [];
    if (!w.exercises.some((e) => e.sets.some((s) => s.completed))) return note('workout-empty', 'exercises', w.title, null), [];
    if (w.status === 'active') note('workout-unfinished', 'status', w.status, 'completed');

    const start = Math.floor(w.startedAt);
    const end = Math.floor(endOf(w, run, note));
    const at = (ms: number) => run.iso(ms, start);
    const made: WorkoutExercise[] = [];
    let mass: { at: number; kg: number } | null = null;

    w.exercises.forEach((e, i) => {
      const where = `exercises.${i}`;
      if (!e.sets.some((s) => s.completed)) return note('exercise-empty', where, e.name, null);
      const found = exercises.find(mentionInWorkout(e), note, where);
      const columns = columnsOf(e.metrics, found);
      if (columns.size === 0) note('own-columns', `${where}.metrics`, e.metrics, found.metrics);
      const metrics = columns.size ? [...columns.keys()] : [...found.metrics];
      const sets: WorkoutSet[] = [];
      e.sets.forEach((s, j) => {
        const here = `${where}.sets.${j}`;
        if (!s.completed) return note('set-not-done', here, s.values, null);
        const numbers = numbersOf(s.values, e.metrics, found, columns);
        const done = s.completedAt == null ? end : Math.min(end, Math.max(start, Math.floor(s.completedAt)));
        if (s.completedAt == null || done !== Math.floor(s.completedAt)) note('set-time', `${here}.completedAt`, s.completedAt ?? null, at(done));
        if (s.bodyMassKg != null) {
          if (s.bodyMassKg < 20 || s.bodyMassKg > 400) note('body-weight-left', `${here}.bodyMassKg`, s.bodyMassKg, null);
          else if (!mass || done >= mass.at) mass = { at: done, kg: s.bodyMassKg };
        }
        sets.push({
          id: run.id('set', w.id, i, j),
          type: s.typeId,
          values: numbers.values,
          restSec: restOf(s.restSeconds ?? e.restSeconds, note, `${here}.restSeconds`),
          note: noteOf(numbers.words, s.note, note, here),
          doneAt: at(done),
          templateSetId: null,
          turn: null,
        });
      });
      const name = readable(e.name).trim() === '' ? found.name : nameOf(e.name, 80, found.name, note, `${where}.name`);
      made.push({
        id: run.id('workout exercise', w.id, i),
        exerciseId: found.id,
        name,
        metrics,
        setTypes: offered([...e.setTypes, ...sets.map((s) => s.type)], metrics),
        display: displayOf(e.units, found, metrics, note, where),
        note: textOf(e.note, NOTE_MOST.exercise, note, `${where}.note`),
        templateExerciseId: null,
        supersetId: null,
        progression: stepOf(e),
        sets,
      });
    });

    const templateId = w.templateId ? (links.templates.get(w.templateId) ?? null) : null;
    if (w.templateId && !templateId) note('template-gone', 'templateId', w.templateId, null);
    const routineId = w.scheduled ? links.routines.get(w.scheduled.routineId) : undefined;
    const scheduled = w.scheduled && routineId && w.scheduled.occurrence <= 100_000 ? { routineId, occurrence: w.scheduled.occurrence } : null;
    if (w.scheduled && !scheduled) note('routine-gone', 'scheduled', w.scheduled, null);
    // The weight its last ticked set was saved with, else the last weigh-in by then: never one from later.
    const weighIn = mass ? null : (weights.filter((m) => Date.parse(m.at) <= start).sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.id < b.id ? -1 : 1))[0] ?? null);
    return [
      {
        id: run.id('workout', w.id),
        name: nameOf(w.title, 80, 'Workout', note, 'title'),
        templateId,
        templateVersion: null,
        scheduled,
        startedAt: at(start),
        endedAt: at(end),
        note: textOf(w.notes, NOTE_MOST.workout, note, 'notes'),
        bodyMassKg: (mass as { kg: number } | null)?.kg ?? weighIn?.value ?? null,
        bodyMassWeighInId: weighIn?.id ?? null,
        exercises: made,
        records: [],
        audience: 'default',
        companions: [],
        updatedAt: at(end),
      },
    ];
  });
}

// ── templates ─────────────────────────────────────────────────────────────────

/** An old progression rule as Swole's nearest one. The two apps work out the next target differently, so it is offered and never put on by itself. */
export interface Offer {
  exerciseId: string;
  /** The old template it was in. */
  templateId: string;
  was: OldRule;
  /** Null: Swole has no rule like it. */
  rule: Progression | null;
  /** The old rule went lighter after misses in a way Swole's can't, so the offer goes without. */
  withoutDeload: boolean;
}

/** `targets`: what each working set of the template aims for, by column. */
export function offerOf(was: OldRule, metrics: readonly MetricId[], targets: readonly Partial<Record<MetricId, number>>[], kindOf: (key: string) => MeasuredKind | undefined): Pick<Offer, 'rule' | 'withoutDeload'> {
  const none = { rule: null, withoutDeload: false };
  const loaded = metrics.includes('load') || metrics.includes('added_load');
  const base = { missLimit: null, deloadPercent: null, sets: [] };
  switch (was.rule) {
    case 'linear-load': {
      const reps = [...new Set(targets.map((t) => t.reps))];
      if (was.step.kind !== 'absolute' || was.step.si > 500 || !loaded || reps.length !== 1 || !reps[0]) return none;
      const d = was.deload;
      const fits = d != null && d.afterMisses <= 10 && Number.isInteger(d.pct) && d.pct <= 50;
      return {
        rule: { ...base, climb: 'reps', from: reps[0], to: reps[0], step: 1, loadStepKg: was.step.si, ...(fits ? { missLimit: d.afterMisses, deloadPercent: d.pct } : {}) },
        withoutDeload: d != null && !fits,
      };
    }
    case 'double-progression':
      if (was.step.kind !== 'absolute' || was.step.si > 500 || !loaded || !metrics.includes('reps') || was.repMax > 1000 || was.repMin > was.repMax) return none;
      return { rule: { ...base, climb: 'reps', from: was.repMin, to: was.repMax, step: 1, loadStepKg: was.step.si }, withoutDeload: false };
    case 'weekly-increase':
      return none;
    case 'reps-time-increase': {
      const kind = kindOf(was.metricKey);
      const climb = kind === 'count' ? 'reps' : kind === 'duration' ? 'duration' : null;
      if (!climb || !metrics.includes(climb) || was.step > 86_400 || (climb === 'reps' && !Number.isInteger(was.step))) return none;
      const from = targets.map((t) => t[climb] ?? 0).reduce((a, b) => Math.min(a, b), Infinity);
      if (!(from > 0 && Number.isFinite(from))) return none;
      return { rule: { ...base, climb, from, to: null, step: was.step, loadStepKg: null }, withoutDeload: false };
    }
    default:
      return was satisfies never;
  }
}

const WORKING = new Set(['main', 'left', 'right']);

export interface MadeTemplates {
  templates: Template[];
  /** Old id → new id, of the ones that moved. */
  ids: Map<string, string>;
  offers: Offer[];
}

export function templatesOf(run: Run, account: OldAccount, exercises: Exercises): MadeTemplates {
  const ids = new Map<string, string>();
  const offers: Offer[] = [];
  const named = run.to.templateNames.map((name, i) => ({ id: `there ${i}`, name }));
  const inOrder = saved(account.templates).sort((a, b) => a.updatedAt - b.updatedAt || (a.id < b.id ? -1 : 1));
  const templates = inOrder.map((t: OldTemplate): Template => {
    const note = run.on('template', t.id);
    const id = run.id('template', t.id);
    ids.set(t.id, id);
    const wanted = nameOf(t.title, 80, 'Template', note, 'title').replace(/\s+/g, ' ');
    const name = uniqueTemplateName(wanted, named);
    if (name !== wanted) note('name-numbered', 'title', wanted, name);
    named.push({ id, name });
    const at = run.changedAt(t.updatedAt);
    return {
      id,
      name,
      note: '',
      createdAt: at,
      updatedAt: at,
      exercises: t.exercises.map((e: OldTemplateExercise, i): TemplateExercise => {
        const where = `exercises.${i}`;
        const mention = mentionInTemplate(e);
        const found = exercises.find(mention, note, where);
        // A plan starts with the exercise's own columns, so it is planned in them.
        const old = 'metrics' in e ? e.metrics : (exercises.columns.get(mention.oldId ?? '') ?? [...LISTED_COLUMNS].map(([key, kind]) => ({ key, kind })));
        const into = new Map([...columnsOf(old, found)].filter(([m]) => found.metrics.includes(m)));
        const sets = e.sets.map((s, j) => {
          const here = `${where}.sets.${j}`;
          const numbers = numbersOf(s.values, old, found, into);
          return {
            id: run.id('template set', t.id, i, j),
            type: s.typeId,
            values: numbers.values,
            restSec: restOf(s.restSeconds ?? e.restSeconds, note, `${here}.restSeconds`),
            note: noteOf(numbers.words, null, note, here),
            doneAt: null,
            templateSetId: null,
            turn: null,
          };
        });
        const metrics = [...found.metrics];
        if ('progression' in e && e.progression)
          offers.push({
            exerciseId: found.id,
            templateId: t.id,
            was: e.progression,
            ...offerOf(e.progression, metrics, sets.filter((s) => WORKING.has(s.type)).map((s) => s.values), (key) => old.find((c) => c.key === key)?.kind),
          });
        return {
          id: run.id('template exercise', t.id, i),
          exerciseId: found.id,
          name: found.name,
          metrics,
          setTypes: offered([...found.setTypes, ...sets.map((s) => s.type)], metrics),
          display: 'units' in e ? displayOf(e.units, found, metrics, note, where) : {},
          note: '',
          templateExerciseId: null,
          supersetId: null,
          progression: null,
          sets,
        };
      }),
    };
  });
  return { templates, ids, offers };
}

// ── routines ──────────────────────────────────────────────────────────────────

export function routinesOf(run: Run, account: OldAccount, made: MadeTemplates): { routines: Routine[]; ids: Map<string, string>; placeholders: Template[] } {
  const ids = new Map<string, string>();
  const placeholders = new Map<string, Template>();
  const within = (day: string) => day >= '1970-01-01' && day <= run.horizon;
  const inOrder = saved(account.routines).sort((a, b) => (a.id < b.id ? -1 : 1));
  const routines = inOrder.flatMap((r: OldRoutine): Routine[] => {
    const note = run.on('routine', r.id);
    if (!within(r.startDate) || (r.planFrom != null && !within(r.planFrom))) return note('routine-dates', 'startDate', r.startDate, null), [];
    const used = r.schedule.kind === 'weekly' ? Object.values(r.schedule.days).filter((x) => x != null) : r.schedule.sequence;
    if (used.length === 0) return note('routine-no-days', 'schedule', r.title, null), [];
    if (r.schedule.kind === 'rotation' && used.length > ROTATION_STEPS_MAX) return note('routine-steps', 'schedule', used.length, null), [];

    const template = (old: string, where: string): string => {
      const there = made.ids.get(old);
      if (there) return there;
      const at = run.changedAt(r.updatedAt);
      const id = run.id('deleted template', old);
      note('routine-template', where, old, 'Deleted template');
      if (!placeholders.has(old)) placeholders.set(old, { id, name: 'Deleted template', note: '', exercises: [], createdAt: at, updatedAt: at });
      return id;
    };
    const open = Date.parse(r.endDate) - Date.parse(r.startDate) > 3653 * 86_400_000;
    // "carry-extend" pushes the end back; with no end there is nothing to push, and "carry" is the same plan.
    const missedPolicy = open && r.missedPolicy === 'carry-extend' ? 'carry' : r.missedPolicy;
    if (open) note('routine-open', 'endDate', `${r.endDate}, ${r.missedPolicy}`, missedPolicy);
    const known = isTimeZone(r.timeZone) && r.timeZone.length <= 64;
    if (!known) note('routine-zone', 'timeZone', r.timeZone, run.to.timeZone);
    const past = r.history ?? [];
    const history = past.filter((h) => within(h.date)).slice(-HISTORY_MOST);
    if (history.length < past.length) note('routine-history', 'history', past.length, history.length);
    const id = run.id('routine', r.id);
    ids.set(r.id, id);
    const at = run.changedAt(r.updatedAt);
    return [
      {
        id,
        name: nameOf(r.title, 80, 'Routine', note, 'title'),
        note: '',
        schedule:
          r.schedule.kind === 'weekly'
            ? { kind: 'weekly', days: Object.fromEntries(Object.entries(r.schedule.days).flatMap(([d, t]) => (t == null ? [] : [[d, template(t, `schedule.days.${d}`)]]))) }
            : { kind: 'rotation', days: [...new Set(r.schedule.trainingDays)], sequence: r.schedule.sequence.map((t, i) => template(t, `schedule.sequence.${i}`)) },
        missedPolicy,
        startDate: r.startDate,
        endDate: open ? null : r.endDate,
        timeZone: known ? r.timeZone : run.to.timeZone,
        reminder: r.reminder ?? null,
        planFrom: r.planFrom ?? null,
        history: history.map((h, i) => ({ date: h.date, templateId: template(h.templateId, `history.${i}`), status: h.status })),
        endedAt: null,
        createdAt: at,
        updatedAt: at,
      },
    ];
  });
  return { routines, ids, placeholders: [...placeholders.values()] };
}
