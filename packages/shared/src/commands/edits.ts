/**
 * What an editor's Save sends (build spec §6.6): the fine-grained commands that turn the document as
 * the editor loaded it (its base) into the draft, and nothing else. Rows an agent added or changed
 * meanwhile are left alone, because no command names them; a command on a row deleted elsewhere is
 * refused and listed under "Couldn't sync". The phone queues them under one group, so Undo of the
 * save undoes them all. Pure: applied to the base, they give the draft (edits.test.ts).
 */
import type { CustomExercise } from '../exercises.ts';
import type { MetricId } from '../metrics.ts';
import type { Routine } from '../routines.ts';
import type { Template } from '../templates.ts';
import type { WorkoutExercise, WorkoutSet } from '../workout.ts';
import { blocksOf, type Block } from '../supersets.ts';
import type { CommandInput, CommandName } from './index.ts';
import { ownExerciseFields } from './exercises.ts';

export interface Edit<N extends CommandName = CommandName> {
  command: N;
  input: CommandInput<N>;
}
const edit = <N extends CommandName>(command: N, input: CommandInput<N>): Edit => ({ command, input }) as Edit;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The draft of a template being edited: what the editor changes. */
export type TemplateDraftContent = Pick<Template, 'name' | 'note'> & { exercises: readonly WorkoutExercise[] };

/** Set fields as update/add commands take them: values per column, and the columns to empty. */
function setFields(s: WorkoutSet, metrics: readonly MetricId[]) {
  return {
    type: s.type,
    values: { ...s.values },
    clear: metrics.filter((m) => s.values[m] == null),
    restSec: s.restSec,
    note: s.note,
  };
}

/** What changed on a kept set: only those fields. */
function setPatch(was: WorkoutSet, now: WorkoutSet) {
  const values: Partial<Record<MetricId, number>> = {};
  const clear: MetricId[] = [];
  for (const m of new Set([...Object.keys(was.values), ...Object.keys(now.values)] as MetricId[])) {
    if (was.values[m] === now.values[m]) continue;
    if (now.values[m] == null) clear.push(m);
    else values[m] = now.values[m];
  }
  return {
    ...(was.type !== now.type ? { type: now.type } : {}),
    ...(Object.keys(values).length ? { values } : {}),
    ...(clear.length ? { clear } : {}),
    ...(was.restSec !== now.restSec ? { restSec: now.restSec } : {}),
    ...(was.note !== now.note ? { note: now.note } : {}),
  };
}

/** The longest run of `xs` that is already increasing: the items that need not move. */
function increasing(xs: readonly number[]): Set<number> {
  const tails: number[] = [];
  const prev: number[] = [];
  const at: number[] = [];
  xs.forEach((x, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[tails[mid]!]! < x) lo = mid + 1;
      else hi = mid;
    }
    prev[i] = lo > 0 ? tails[lo - 1]! : -1;
    tails[lo] = i;
    at[i] = lo;
  });
  const keep = new Set<number>();
  for (let i = tails.length ? tails[tails.length - 1]! : -1; i >= 0; i = prev[i]!) keep.add(i);
  return keep;
}

/**
 * A template's edits: rename and note, exercises removed, swapped, moved and added (with the sets the
 * editor planned), and per kept exercise its note, units and set changes. `base` null: a new template.
 * `restore`: it was deleted elsewhere while open and the user kept theirs, so it comes back first.
 */
export function templateEdits(templateId: string, base: TemplateDraftContent | null, draft: TemplateDraftContent, o: { restore?: boolean } = {}): Edit[] {
  const now = blocksOf(draft.exercises).filter((b) => b.superset);
  const labels = new Map(now.flatMap((b, i) => b.exercises.map((e) => [e.id, String(i + 1)] as const)));
  const turns = new Map(now.flatMap((b) => b.turns.map((x, i) => [x.set.id, i + 1] as const)));
  if (!base)
    return [
      edit('create_template', {
        name: draft.name,
        note: draft.note,
        exercises: draft.exercises.map((e) => ({
          exerciseId: e.exerciseId,
          note: e.note,
          display: { ...e.display },
          superset: labels.get(e.id) ?? null,
          sets: e.sets.map((s) => ({ type: s.type, values: { ...s.values }, restSec: s.restSec, note: s.note, ...(turns.has(s.id) ? { turn: turns.get(s.id)! } : {}) })),
        })),
      }),
    ];
  const out: Edit[] = o.restore ? [edit('restore_template', { templateId })] : [];
  if (draft.name !== base.name) out.push(edit('rename_template', { templateId, name: draft.name }));
  if (draft.note !== base.note) out.push(edit('update_template_note', { templateId, note: draft.note }));

  // A superset that changed is split first and made again last, so in between its exercises move, come and go
  // like any others. The rests are the editor's own: every set that has another one is sent as such.
  const shape = (b: Block) => `${b.exercises.map((e) => e.id).join()}|${b.turns.map((x) => x.set.id).join()}`;
  const was = new Map(blocksOf(base.exercises).flatMap((b) => (b.superset ? [[b.key, shape(b)] as const] : [])));
  const unchanged = new Set(now.filter((b) => was.get(b.key) === shape(b)).map((b) => b.key));
  for (const b of blocksOf(base.exercises)) if (b.superset && !unchanged.has(b.key)) out.push(edit('split_template_superset', { instanceId: b.exercises[0]!.id, keepRests: true }));

  const baseById = new Map(base.exercises.map((e, i) => [e.id, { e, i }]));
  const draftIds = new Set(draft.exercises.map((e) => e.id));
  for (const e of base.exercises) if (!draftIds.has(e.id)) out.push(edit('remove_template_exercise', { instanceId: e.id }));

  // Kept exercises that are out of order move after the kept one before them; the rest stay put.
  const kept = draft.exercises.filter((e) => baseById.has(e.id));
  const stay = increasing(kept.map((e) => baseById.get(e.id)!.i));
  kept.forEach((e, i) => {
    if (!stay.has(i)) out.push(edit('move_template_exercise', { instanceId: e.id, afterId: i > 0 ? kept[i - 1]!.id : null }));
  });

  draft.exercises.forEach((e, i) => {
    const was = baseById.get(e.id)?.e;
    if (!was) {
      out.push(
        edit('add_template_exercise', {
          templateId,
          exerciseId: e.exerciseId,
          afterId: i > 0 ? draft.exercises[i - 1]!.id : null,
          id: e.id,
          note: e.note,
          display: { ...e.display },
          sets: e.sets.map((s) => ({ id: s.id, ...setFields(s, e.metrics) })),
        }),
      );
      return;
    }
    const swapped = was.exerciseId !== e.exerciseId;
    if (swapped) out.push(edit('replace_template_exercise', { instanceId: e.id, exerciseId: e.exerciseId }));
    const display: Partial<Record<MetricId, string | null>> = {};
    const before = swapped ? {} : was.display;
    for (const m of new Set([...Object.keys(before), ...Object.keys(e.display)] as MetricId[]))
      if (before[m] !== e.display[m]) display[m] = e.display[m] ?? null;
    if (e.note !== was.note || Object.keys(display).length)
      out.push(edit('update_template_exercise', { instanceId: e.id, ...(e.note !== was.note ? { note: e.note } : {}), ...(Object.keys(display).length ? { display } : {}) }));
    const wasSets = new Map(was.sets.map((s) => [s.id, s]));
    const nowIds = new Set(e.sets.map((s) => s.id));
    for (const s of was.sets) if (!nowIds.has(s.id)) out.push(edit('remove_template_set', { setId: s.id }));
    // Sets put in another order (a superset reordered, then split up): the set_template_superset below does it for one that stands.
    const same = e.sets.filter((s) => wasSets.has(s.id));
    const at = new Map(was.sets.map((s, i) => [s.id, i]));
    const still = increasing(same.map((s) => at.get(s.id)!));
    if (!turns.has(e.sets[0]?.id ?? ''))
      same.forEach((s, j) => {
        if (!still.has(j)) out.push(edit('move_template_set', { setId: s.id, afterId: j > 0 ? same[j - 1]!.id : null }));
      });
    e.sets.forEach((s, j) => {
      const prev = wasSets.get(s.id);
      if (!prev) {
        out.push(edit('add_template_set', { instanceId: e.id, afterId: j > 0 ? e.sets[j - 1]!.id : null, id: s.id, ...setFields(s, e.metrics) }));
        return;
      }
      // A swapped exercise's sets start again from the new exercise: send each one whole.
      const patch = swapped ? setFields(s, e.metrics) : setPatch(prev, s);
      if (Object.keys(patch).length) out.push(edit('update_template_set', { setId: s.id, ...patch }));
    });
  });
  for (const b of now)
    if (!unchanged.has(b.key))
      out.push(edit('set_template_superset', { templateId, instanceIds: b.exercises.map((e) => e.id), setIds: b.turns.map((x) => x.set.id), supersetId: b.key, keepRests: true }));
  return out;
}

type RoutineFields = Pick<Routine, 'name' | 'note' | 'schedule' | 'missedPolicy' | 'startDate' | 'endDate' | 'reminder' | 'timeZone'>;

/**
 * A routine's edit: the fields that changed (a new routine: create it). `restore`: it was deleted
 * elsewhere while open and the user kept theirs, so it comes back first.
 */
export function routineEdits(routineId: string, base: RoutineFields | null, draft: RoutineFields, o: { restore?: boolean } = {}): Edit[] {
  // Only the form's fields: a stored routine's history, plan start and times are the handler's.
  const fields = { name: draft.name, note: draft.note, schedule: draft.schedule, missedPolicy: draft.missedPolicy, startDate: draft.startDate, endDate: draft.endDate, reminder: draft.reminder };
  if (!base) return [edit('create_routine', { ...fields, timeZone: draft.timeZone })];
  const changed = Object.fromEntries(Object.entries(fields).filter(([k, v]) => !same(base[k as keyof RoutineFields], v)));
  return [
    ...(o.restore ? [edit('restore_routine', { routineId })] : []),
    ...(Object.keys(changed).length ? [edit('update_routine', { routineId, ...changed } as CommandInput<'update_routine'>)] : []),
  ];
}

/** Your own exercise's edit: the form's fields that changed (a new one: create it, `forkedFromId` kept). `restore` as for routines. */
export function exerciseEdits(base: CustomExercise | null, draft: CustomExercise, o: { restore?: boolean } = {}): Edit[] {
  const now = ownExerciseFields(draft);
  if (!base) return [edit('create_exercise', { ...now, forkedFromId: draft.forkedFromId ?? null })];
  const was = ownExerciseFields(base);
  const changed = Object.fromEntries(Object.entries(now).filter(([k, v]) => !same(was[k as keyof typeof was], v)));
  return [
    ...(o.restore ? [edit('restore_exercise', { exerciseId: base.id })] : []),
    ...(Object.keys(changed).length ? [edit('update_exercise', { exerciseId: base.id, ...changed } as CommandInput<'update_exercise'>)] : []),
  ];
}
