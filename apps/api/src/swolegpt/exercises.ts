/** The person's own exercises, and finding which exercise an old workout or template meant. */
import { CATEGORIES, EQUIPMENT, metricValueProblem, setTypesFor, type CustomExercise, type Exercise, type MetricId, type SetValues } from '@swole/shared';
import { nameOf, plainName, readable, shortened, textOf, type Note, type Run, type Target } from './common.js';
import { OUTCOMES, type OldAccount, type OldDraft, type OldExercise, type OldTemplateExercise, type OldWorkoutExercise } from './input.js';
import { LISTED_COLUMNS, MEASURED_KINDS, OLD_REGIONS, type MeasuredKind } from './vocabulary.js';

export const isDraft = (r: object): r is OldDraft => 'draft' in r && (r as { draft: unknown }).draft === true;
export const saved = <T extends object>(list: readonly (T | OldDraft)[]) => list.filter((r): r is Exclude<T, OldDraft> => !isDraft(r));

type OldColumns = readonly { key: string; kind: MeasuredKind }[];

/** Swole's column for a kind of number on this exercise: a weight is added weight on one that lifts the body. */
export const columnOf = (kind: MeasuredKind, e: Pick<Target, 'bodyFraction'>): MetricId | null => (kind === 'weight' && e.bodyFraction > 0 ? 'added_load' : MEASURED_KINDS[kind].column);

/** Which old column fills each of Swole's: the first of its kind. */
export function columnsOf(old: OldColumns, e: Pick<Target, 'bodyFraction'>): Map<MetricId, string> {
  const out = new Map<MetricId, string>();
  const seen = new Set<string>();
  for (const { key, kind } of old) {
    if (seen.has(key)) continue;
    seen.add(key);
    const column = columnOf(kind, e);
    if (column && !out.has(column)) out.set(column, key);
  }
  return out;
}

/** A set's numbers in Swole's columns; what no column of `into` holds comes back as words for its note. */
export function numbersOf(values: Record<string, number | null>, old: OldColumns, e: Pick<Target, 'bodyFraction'>, into: ReadonlyMap<MetricId, string>): { values: SetValues; words: string[] } {
  const kinds = new Map([...old].reverse().map((c) => [c.key, c.kind]));
  const out: SetValues = {};
  const words: string[] = [];
  for (const [key, v] of Object.entries(values)) {
    if (v == null) continue;
    const kind = kinds.get(key);
    const column = kind && columnOf(kind, e);
    if (column && into.get(column) === key && metricValueProblem(column, v) === null) out[column] = v;
    else if (!kind) words.push(`${readable(key)} ${v}`);
    else if (column && into.has(column) && into.get(column) !== key) words.push(`${readable(key)}: ${MEASURED_KINDS[kind].say(v)}`);
    else words.push(MEASURED_KINDS[kind].say(v));
  }
  return { values: out, words };
}

/** Shares by muscle: an old region is split evenly over the muscles SwoleGPT read it as, and all add up to exactly 1. */
export function musclesOf(shares: readonly { slug: string; share: number }[]): Exercise['muscles'] {
  const by = new Map<string, number>();
  for (const { slug, share } of shares) {
    const parts = OLD_REGIONS.get(slug) ?? [slug];
    for (const p of parts) by.set(p, (by.get(p) ?? 0) + share / parts.length);
  }
  const sum = [...by.values()].reduce((a, b) => a + b, 0);
  return [...by].map(([slug, share]) => ({ slug: slug as Exercise['muscles'][number]['slug'], share: Math.min(1, share / sum) })).filter((m) => m.share > 0);
}

const known = <T extends string>(list: readonly { id: T }[]) => {
  const ids = new Set<string>(list.map((x) => x.id));
  return (id: string): id is T => ids.has(id);
};
const isEquipment = known(EQUIPMENT);
const isCategory = known(CATEGORIES);

/** Whether two lists share out the work alike. */
export function sameMuscles(a: Exercise['muscles'], b: Exercise['muscles']): boolean {
  const share = new Map(b.map((m) => [m.slug, m.share]));
  return a.length === b.length && a.every((m) => Math.abs(m.share - (share.get(m.slug) ?? 0)) < 1e-6);
}

/** Lists the old columns no column of Swole's is filled from. Their numbers, if any, are in the notes. */
export function columnsLeft(old: OldColumns, into: ReadonlyMap<MetricId, string>, note: Note, where: string) {
  for (const key of new Set(old.map((c) => c.key))) if (![...into.values()].includes(key)) note('column-left', where, key, null);
}

function ownExercise(run: Run, e: OldExercise): CustomExercise {
  const note = run.on('exercise', e.id);
  run.keptBack(e, OUTCOMES.exercise, note);
  const bodyFraction = e.loadFraction ?? 0;
  const columns = columnsOf(e.metrics, { bodyFraction });
  if (columns.size === 0) note('own-columns', 'metrics', e.metrics, ['reps']);
  columnsLeft(e.metrics, columns, note, 'metrics');
  for (const m of e.muscles) if (OLD_REGIONS.has(m.slug)) note('muscles-split', 'muscles', m.slug, OLD_REGIONS.get(m.slug));
  const metrics: MetricId[] = columns.size ? [...columns.keys()] : ['reps'];
  const defaults: SetValues = {};
  for (const [key, v] of Object.entries(e.defaultValues ?? {})) {
    if (v == null) continue;
    const column = [...columns].find(([, k]) => k === key)?.[0];
    if (column && metricValueProblem(column, v) === null) defaults[column] = v;
    else note('usual-value-left', `defaultValues.${key}`, v, null);
  }
  const names: string[] = [];
  for (const a of e.aliases ?? []) {
    const name = readable(a).trim() === '' ? '' : nameOf(a, 80, '', note, 'aliases');
    if (name === '' || names.includes(name) || names.length === 20) note('other-name-left', 'aliases', a, null);
    else names.push(name);
  }
  for (const c of e.categories) if (!isCategory(c)) note('category-left', 'categories', c, null);
  for (const q of e.equipment) if (!isEquipment(q)) note('equipment-other', 'equipment', q, 'other');
  const sets = Math.min(20, Math.max(1, Math.round(e.defaultSetCount)));
  if (sets !== e.defaultSetCount) note('usual-sets', 'defaultSetCount', e.defaultSetCount, sets);
  return {
    id: run.became('exercise', e.id, run.id('exercise', e.id)),
    name: nameOf(e.name, 80, 'Exercise', note, 'name'),
    aliases: names,
    muscles: musclesOf(e.muscles),
    bodyFraction,
    categories: [...new Set(e.categories.filter(isCategory))],
    equipment: [...new Set(e.equipment.map((q) => (isEquipment(q) ? q : 'other')))],
    movementPattern: e.movementPattern,
    metrics,
    setTypes: e.setTypes.length ? [...new Set(e.setTypes)] : ['main'],
    defaultSetCount: sets,
    defaults,
    description: textOf(e.description, 4000, note, 'description'),
    imagePath: null,
    forkedFromId: null,
    updatedAt: run.changedAt(e.updatedAt, note),
  };
}

/** What an old workout or template says of the exercise it used. */
export interface Mention {
  oldId: string | null;
  name: string | null;
  columns: OldColumns;
  setTypes: Exercise['setTypes'];
  muscles: readonly { slug: string; share: number }[];
  loadFraction: number | null;
  /** When it was said, ms. */
  at: number;
}
export const mentionInWorkout = (e: OldWorkoutExercise, at: number): Mention => ({
  at,
  oldId: e.catalogExerciseId || null,
  name: e.name,
  columns: e.metrics,
  setTypes: e.setTypes,
  muscles: e.muscles ?? [],
  loadFraction: e.loadFraction ?? null,
});
/** The columns a template's numbers name, when it carries no columns of its own. */
const listedColumns = (e: OldTemplateExercise): OldColumns =>
  [...new Set(e.sets.flatMap((s) => Object.keys(s.values)))].flatMap((key) => {
    const kind = LISTED_COLUMNS.get(key);
    return kind ? [{ key, kind }] : [];
  });
export function mentionInTemplate(e: OldTemplateExercise, at: number): Mention {
  const none = {
    at, muscles: [], loadFraction: null, setTypes: [...new Set(e.sets.map((s) => s.typeId))], columns: listedColumns(e) };
  if ('unresolved' in e) return { ...none, oldId: e.unresolved.catalogExerciseId || null, name: e.unresolved.name };
  if ('name' in e) return { at, oldId: e.catalogExerciseId || null, name: e.name, columns: e.metrics, setTypes: e.setTypes, muscles: e.muscles ?? [], loadFraction: e.loadFraction ?? null };
  return { ...none, oldId: e.catalogExerciseId, name: null };
}

/**
 * Finds what each mention means, always in this order: Swole's list by id; the person's own by id; for one with no id,
 * the only exercise with that name; else one made again from the newest workout that has it (then the newest template).
 */
export class Exercises {
  readonly own: CustomExercise[] = [];
  /** Made again for an exercise that was deleted: archived, so it is in the history and not in the list. */
  readonly archived: string[] = [];
  /** The columns of the person's own exercises, for templates, which name them by key alone. */
  readonly columns = new Map<string, OldColumns>();
  private readonly byId = new Map<string, Target>();
  private readonly byName = new Map<string, string[]>();
  private readonly newest = new Map<string, Mention>();
  private readonly run: Run;

  constructor(run: Run, account: OldAccount) {
    this.run = run;
    for (const e of saved(account.exercises)) {
      const there = run.to.already.get(run.id('exercise', e.id));
      const made = there ?? ownExercise(run, e);
      if (!there) this.own.push(made as CustomExercise);
      this.byId.set(e.id, made);
      this.columns.set(e.id, e.metrics);
      const key = plainName(e.name);
      this.byName.set(key, [...(this.byName.get(key) ?? []), e.id]);
    }
    const newestFirst = <T extends { id: string }>(list: T[], at: (x: T) => number) => list.sort((a, b) => at(b) - at(a) || (a.id < b.id ? -1 : 1));
    const mentions = [
      ...newestFirst(saved(account.workouts), (w) => w.startedAt).flatMap((w) => w.exercises.map((e) => mentionInWorkout(e, w.startedAt))),
      ...newestFirst(saved(account.templates), (t) => t.updatedAt).flatMap((t) => t.exercises.map((e) => mentionInTemplate(e, t.updatedAt))),
    ];
    for (const m of mentions) {
      const key = this.keyOf(m);
      const had = this.newest.get(key);
      if (!had || (had.name === null && m.name !== null)) this.newest.set(key, m);
    }
  }

  private keyOf = (m: Mention) => (m.oldId ? JSON.stringify(['id', m.oldId]) : JSON.stringify(['name', plainName(m.name ?? '')]));

  find(m: Mention, note: Note, where: string): Target {
    if (m.oldId) {
      // One that was deleted in SwoleGPT since an earlier import is still in Swole.
      const found = this.run.to.exercise(m.oldId) ?? this.byId.get(m.oldId) ?? this.run.to.already.get(this.run.id('exercise', m.oldId));
      if (found) return found;
    } else {
      const key = plainName(m.name ?? '');
      const named = key === '' ? [] : [...this.run.to.exercisesNamed(key), ...(this.byName.get(key) ?? [])];
      if (named.length === 1) {
        const found = this.run.to.exercise(named[0]!) ?? this.byId.get(named[0]!)!;
        note('exercise-by-name', where, m.name, found.name);
        return found;
      }
    }
    const made = this.remade(m);
    note('exercise-remade', where, m.name ?? m.oldId, made.name);
    return made;
  }

  private readonly again = new Map<string, Target>();
  private remade(m: Mention): Target {
    const key = this.keyOf(m);
    const id = this.run.id('exercise again', key);
    const had = this.again.get(key) ?? this.run.to.already.get(id);
    if (had) return had;
    const from = this.newest.get(key)!;
    const bodyFraction = from.loadFraction ?? 0;
    const columns = [...columnsOf(from.columns, { bodyFraction }).keys()];
    const made: CustomExercise = {
      id,
      name: shortened(readable(from.name ?? '').trim(), 80) || (m.oldId ? 'Deleted exercise' : 'Exercise'),
      aliases: [],
      muscles: musclesOf(from.muscles),
      bodyFraction,
      categories: [],
      equipment: [],
      movementPattern: 'other',
      metrics: columns.length ? columns : ['reps'],
      setTypes: from.setTypes.length ? [...new Set(from.setTypes)] : ['main'],
      defaultSetCount: 3,
      defaults: {},
      description: '',
      imagePath: null,
      forkedFromId: null,
      updatedAt: this.run.changedAt(from.at),
    };
    this.again.set(key, made);
    this.own.push(made);
    if (m.oldId) this.archived.push(made.id);
    return made;
  }
}

/** The set types a plan offers: the exercise's, what its own sets use, and the techniques its columns allow. */
export const offered = (types: Exercise['setTypes'], metrics: readonly MetricId[]) => setTypesFor(types, metrics);
