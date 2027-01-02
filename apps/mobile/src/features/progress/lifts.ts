/**
 * The lifts Progress follows (lifestyle B-5, S-6, ADR 0093): the ones the user picked, kept on this phone (a display
 * choice, like a chart range, so no account column and no agent write); until they pick, the ones they train most.
 * Each has its estimated 1-rep max per session from the same performance series the exercise page draws, in the unit
 * that exercise shows, and the body weight each workout used.
 */
import { ONE_BY_ONE, addDays, compareInstants, dayNumber, exerciseSeries, isLine, liftLine, progressKind, relativeSeries, strengthSides, type GlyphSlot, type LiftLine, type LiftPoint, type NoLine, type ResolvedUnits, type BodySide, type StrengthPoint, type Week, type Workout, type WorkoutExercise } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { shortDate } from '../../lib/dates';
import { dayOfAt } from '../body/format';
import type { ExerciseLibrary } from '../exercises/library';
import { exerciseGlyph } from '../exercises/present';
import { perfValueText } from '../performance/present';
import { lookupFacts, type FactsLibrary } from '../performance/records';
import { workoutsWith } from '../workout/read';

export const LIFTS_DRAFT = { kind: 'progress', id: 'lifts' } as const;

export const chosenLifts = (engine: Engine): string[] => engine.drafts.get<string[]>(LIFTS_DRAFT.kind, LIFTS_DRAFT.id) ?? [];

/** Follows a lift, or stops following it; the order chosen is the order shown. */
export function toggleLift(engine: Engine, exerciseId: string, on: boolean): void {
  const cur = chosenLifts(engine).filter((id) => id !== exerciseId);
  engine.drafts.put(LIFTS_DRAFT.kind, LIFTS_DRAFT.id, on ? [...cur, exerciseId] : cur);
}

/** Exercises with an estimated 1-rep max that the user has finished at least once, by name. */
export function liftCandidates(engine: Engine, library: Pick<ExerciseLibrary, 'get'>): { id: string; name: string; glyph: GlyphSlot }[] {
  const ids = engine.sql
    .getAllSync<{ exercise_id: string }>(
      `SELECT DISTINCT e.exercise_id FROM workout_exercises e JOIN workouts w ON w.owner_id = e.owner_id AND w.id = e.workout_id
        WHERE e.owner_id = ? AND w.ended_at IS NOT NULL`,
      engine.owner,
    )
    .map((r) => r.exercise_id);
  return ids
    .flatMap((id) => {
      const e = library.get(id);
      return e && progressKind(e) === 'e1rm' ? [{ id, name: e.name, glyph: exerciseGlyph(e) }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** How many lifts show, and over how many days they are the most trained, until the user picks. */
const MOST_TRAINED = { lifts: 3, days: 84 };

/** The lifts trained in the most workouts lately, the most first. */
export function mostTrained(engine: Engine, library: Pick<ExerciseLibrary, 'get'>, today: string): string[] {
  return engine.sql
    .getAllSync<{ exercise_id: string }>(
      `SELECT e.exercise_id, count(DISTINCT w.id) AS n, max(w.started_at) AS latest FROM workout_exercises e JOIN workouts w ON w.owner_id = e.owner_id AND w.id = e.workout_id
        WHERE e.owner_id = ? AND w.ended_at IS NOT NULL AND w.day > ? GROUP BY e.exercise_id ORDER BY n DESC, latest DESC, e.exercise_id`,
      engine.owner,
      addDays(today, -MOST_TRAINED.days),
    )
    .map((r) => r.exercise_id)
    .filter((id) => {
      const e = library.get(id);
      return !!e && progressKind(e) === 'e1rm';
    })
    .slice(0, MOST_TRAINED.lifts);
}

export interface LiftView {
  id: string;
  name: string;
  /** Its picture in a list. */
  glyph: GlyphSlot;
  /** The units this exercise was last shown in (its own kg or lb). */
  display: WorkoutExercise['display'];
  /** Each session's best e1RM, kg, oldest first. */
  points: LiftPoint[];
  /** The same divided by the body weight that workout used (sessions without one left out). */
  relative: LiftPoint[];
  /** Each day's best set that a trend may count, oldest first, or each side's where it was logged by side (`strengthSides`). */
  best: { side: BodySide | null; points: StrengthPoint[] }[];
}

/** One lift's series from the whole log (at least one workout), named as the library names it now, or as it was last logged if the library no longer has it. `massKg`: the body weight for a workout that has none of its own, as on the exercise page. */
export function liftView(id: string, workouts: readonly Workout[], library: FactsLibrary, massKg: number | null): LiftView {
  const e1rm = exerciseSeries(workouts, id, lookupFacts(library), massKg, library.counted()).find((s) => s.metric === 'e1rm');
  const points = (e1rm?.points ?? []).map((p) => ({ workoutId: p.workoutId, at: p.at, value: p.value }));
  const mass = new Map(workouts.map((w) => [w.id, w.bodyMassKg ?? null]));
  const logged = [...workouts].sort((a, b) => compareInstants(b.startedAt, a.startedAt))[0]!.exercises.find((e) => e.exerciseId === id)!;
  const facts = lookupFacts(library);
  const best = strengthSides(
    workouts.map((w) => ({ day: dayOfAt(w.startedAt), workout: w })),
    id,
    (w) => ({ facts: (x) => ({ muscles: [], bodyFraction: facts(x)?.bodyFraction ?? 0 }), bodyMassKg: w.bodyMassKg ?? massKg, counted: library.counted() }),
  );
  return { best, id, name: library.get(id)?.name ?? logged.name, glyph: exerciseGlyph(library.get(id)), display: logged.display, points, relative: relativeSeries(points, (w) => mass.get(w) ?? null) };
}

/** The views of the lifts that have a finished workout, and every session that had one of them (its day for the night before). */
export function liftsOf(engine: Engine, library: FactsLibrary, ids: readonly string[], massKg: number | null): { lifts: LiftView[]; sessions: { workoutId: string; day: string }[] } {
  const sessions = new Map<string, string>();
  const lifts = ids.flatMap((id) => {
    const workouts = workoutsWith(engine, id);
    if (!workouts.length) return [];
    for (const w of workouts) sessions.set(w.id, dayOfAt(w.startedAt));
    return [liftView(id, workouts, library, massKg)];
  });
  return { lifts, sessions: [...sessions].map(([workoutId, day]) => ({ workoutId, day })) };
}

/** The best on each day from `from` to `to`, oldest first: two sessions on one day are one place on a chart of days. */
export function inRange(points: readonly LiftPoint[], from: string, to: string): LiftPoint[] {
  const best = new Map<string, LiftPoint>();
  for (const p of points) {
    const d = dayOfAt(p.at);
    if (d >= from && d <= to && p.value > (best.get(d)?.value ?? -Infinity)) best.set(d, p);
  }
  return [...best].sort(([a], [b]) => a.localeCompare(b)).map(([, p]) => p);
}

/** The best of each week that has one, oldest first: what a lift is at, so a light day between two heavy ones is no loss of strength. */
export const weekBests = (points: readonly LiftPoint[], weeks: readonly Week[]): LiftPoint[] =>
  weeks.flatMap((w) => {
    const own = inRange(points, w.from, w.to);
    return own.length ? [own.reduce((a, b) => (b.value > a.value ? b : a))] : [];
  });

/** What a lift's line runs through over the range, and its number and move are read from: each workout's best, so there is a line from the second one on, or each week's once there are many. The same choice for its share of body weight. */
export function liftTrend(l: Pick<LiftView, 'points' | 'relative'>, weeks: readonly Week[]): { points: LiftPoint[]; relative: LiftPoint[] } {
  const [from, to] = [weeks[0]!.from, weeks[weeks.length - 1]!.to];
  const within = (points: readonly LiftPoint[]) => points.filter((p) => dayOfAt(p.at) >= from && dayOfAt(p.at) <= to);
  const points = within(l.points);
  return points.length <= ONE_BY_ONE ? { points, relative: within(l.relative) } : { points: weekBests(points, weeks), relative: weekBests(l.relative, weeks) };
}

/** Points as a time chart takes them: by the number of their day. */
export const onDays = (points: readonly LiftPoint[]) => points.map((p) => ({ x: dayNumber(dayOfAt(p.at)), y: p.value }));

/** A lift's estimated 1-rep max in the unit its exercise shows. */
export const liftText = (l: Pick<LiftView, 'display'>, kg: number, units: ResolvedUnits) => perfValueText('e1rm', kg, units, l);

export type SideLine = { side: BodySide | null; line: LiftLine | NoLine };

/** The lift's own lines over the range (ADR 0122), which the muscles on the body are coloured by too, or why it has none: one, or one a side. */
export function linesOf(l: Pick<LiftView, 'best'>, weeks: readonly Week[]): SideLine[] {
  const [from, to] = [weeks[0]!.from, weeks[weeks.length - 1]!.to];
  return l.best.flatMap(({ side, points }) => {
    const line = liftLine(points.filter((p) => p.day >= from && p.day <= to), to);
    return line ? [{ side, line }] : [];
  });
}

const by = (l: Pick<LiftView, 'display'>, kg: number, units: ResolvedUnits) => {
  const text = liftText(l, Math.abs(kg), units);
  return text === liftText(l, 0, units) ? 'No change' : `${kg > 0 ? '+' : '−'}${text}`;
};

/** How far a lift went along its line ("+6 kg"). */
export const lineText = (l: Pick<LiftView, 'display'>, line: LiftLine, units: ResolvedUnits) => by(l, line.endKg - line.startKg, units);

/**
 * How far it went along its lines, so that it never says other than the body does: "+6 kg"; "+6 kg to 19 Dec" when the last workouts
 * were lower for less than a week, which the line leaves out; "Left +6 kg, right −2 kg". Until it has a line, from the first to the last
 * of these; null with fewer than two, and where only the last workouts were lower, which is no trend yet.
 */
export function movedLift(l: Pick<LiftView, 'display'>, points: readonly LiftPoint[], units: ResolvedUnits, lines: readonly SideLine[] = []): string | null {
  const said = lines.flatMap(({ side, line }) => (isLine(line) ? [{ side, text: line.held ? `${lineText(l, line, units)} to ${shortDate(line.to)}` : lineText(l, line, units) }] : []));
  if (said.length) return said.map(({ side, text }, i) => (!side ? text : `${i ? side : side === 'left' ? 'Left' : 'Right'} ${text === 'No change' ? 'no change' : text}`)).join(', ');
  if (points.length < 2 || lines.some(({ line }) => !isLine(line) && line.why === 'light')) return null;
  return by(l, points[points.length - 1]!.value - points[0]!.value, units);
}

/** The largest text size at which a lift's row has room for its line. */
export const LINES_UP_TO = 1.3;

/** Strength against body weight (B-5). */
export const relativeText = (r: number) => `${(Math.round(r * 100) / 100).toFixed(2)} × body weight`;
