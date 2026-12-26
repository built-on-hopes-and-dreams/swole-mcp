import { formatSI, metric, setCount, setType, UNITS, type ResolvedUnits, type TemplateChange, type UnitId, type WorkoutExercise } from '@swole/shared';
import { formatRest, unitFor } from '../workout/format';

/** "5 exercises · 16 sets". */
export function planSummary(exercises: readonly Pick<WorkoutExercise, 'sets'>[]): string {
  const sets = exercises.reduce((n, e) => n + setCount(e.sets), 0);
  const ex = exercises.length;
  if (ex === 0) return 'No exercises yet';
  return `${ex} ${ex === 1 ? 'exercise' : 'exercises'} · ${sets} ${sets === 1 ? 'set' : 'sets'}`;
}

/** "Bench Press, Squat and 2 more". */
export function exerciseNames(exercises: readonly Pick<WorkoutExercise, 'name'>[], show = 3): string {
  const names = exercises.map((e) => e.name);
  if (names.length <= show) return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '');
  return `${names.slice(0, show).join(', ')} and ${names.length - show} more`;
}

const allSame = (xs: readonly (number | null)[]) => xs.every((x) => x === xs[0]);

/** One line a person reads in "Update the template?": what changed, in their units. */
export function changeLine(c: TemplateChange, units: ResolvedUnits): string {
  switch (c.kind) {
    case 'added':
      return `Added ${c.exercise} (${c.sets} ${c.sets === 1 ? 'set' : 'sets'})`;
    case 'removed':
      return `Removed ${c.exercise}`;
    case 'swapped':
      return `Swapped ${c.from} for ${c.to}`;
    case 'order':
      return 'Changed the exercise order';
    case 'superset':
      return 'Changed a superset';
    case 'sets':
      return `${c.exercise}: ${c.from} → ${c.to} sets`;
    case 'type':
      return `${c.exercise}: set ${c.set} is now ${setType(c.to).label.toLowerCase()}`;
    case 'note':
      return `${c.exercise}: new note`;
    case 'unit': {
      const u = unitFor(c.metric, { display: c.to ? { [c.metric]: c.to } : {} }, units) as UnitId | null;
      return `${c.exercise}: ${metric(c.metric).label.toLowerCase()} in ${u ? UNITS[u].symbol : 'its default unit'}`;
    }
    case 'rest': {
      const n = c.to.length;
      if (allSame(c.from) && allSame(c.to)) return `${c.exercise}: rest ${formatRest(c.from[0] ?? null)} → ${formatRest(c.to[0] ?? null)}`;
      return `${c.exercise}: rest changed on ${n} sets`;
    }
    case 'values': {
      const label = metric(c.metric).label.toLowerCase();
      const unit = unitFor(c.metric, { display: c.display }, units);
      const fmt = (v: number | null) => (v == null ? '–' : unit == null ? String(v) : formatSI(unit, v, true));
      const n = c.to.length;
      const sets = n === 1 ? '1 set' : `${n} sets`;
      if (allSame(c.from) && allSame(c.to)) return `${c.exercise}: ${label} ${fmt(c.from[0] ?? null)} → ${fmt(c.to[0] ?? null)} on ${sets}`;
      const up = c.to.every((v, i) => (v ?? 0) >= (c.from[i] ?? 0));
      const down = c.to.every((v, i) => (v ?? 0) <= (c.from[i] ?? 0));
      return `${c.exercise}: ${label} ${up ? 'up' : down ? 'down' : 'changed'} on ${sets}`;
    }
  }
}

/** A plan with every set counted as done, so stats and the muscle map show what it trains. */
export function asPlanned<E extends WorkoutExercise>(exercises: readonly E[], at: string): { exercises: E[] } {
  return { exercises: exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, doneAt: at })) })) };
}
