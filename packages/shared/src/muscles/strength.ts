/**
 * Whether the lifts that train a muscle are going up or down (ADR 0122). A lift is compared only with itself: its best estimated
 * 1-rep max of each workout, as a line over time; how sure the line's direction is follows from how much such estimates differ from
 * one workout to the next. Nothing in an ordinary log measures one muscle alone, so a muscle's reading is that of the lifts in which
 * it does a main part of the work. Pure: workouts in, readings out; nothing is stored. Every number below has its source in the ADR.
 */
import { addDays, dayNumber, type DateKey } from '../calendar.ts';
import { e1rmKg } from '../exercise-stats.ts';
import { effectiveLoadKg } from '../metrics.ts';
import { median, studentTCdf } from '../stats.ts';
import type { StatContext, Workout } from '../workout.ts';
import { leavesOfShareSlug, topLevelGroupIdOf, type MuscleSlug } from './taxonomy.ts';

export const STRENGTH = {
  /** Two points always make a line; the third is the first that can disagree with it. */
  minWorkouts: 3,
  /** Within 14 days a person's strength counts as unchanged (Marzagao 2026), so a line has to be longer than that. */
  minDays: 15,
  /** Strength holds for about 28 days without training (Bosquet 2013): a lift not done since says nothing of now. */
  freshDays: 28,
  /** A week of lighter training is no loss of strength, which holds for about four: a drop counts once it was there before the last 7 days. */
  lightDays: 7,
  /** The formulas were tested up to 20 reps (Whisenant 2003, Reynolds 2006). */
  maxReps: 20,
  /** How much Epley estimates of one person's lift differ within 14 days: SD of ln(1RM), 135,730 comparisons (Marzagao 2026). */
  noise: 0.1026,
  /** What that figure counts for against the user's own workouts: as many as are needed to know one's own (Hopkins 2017: at least 10). */
  noiseWorth: 10,
  /** Above 10 reps an estimate misses by 23 where it missed by 10 (the same table). */
  looseAbove: 10,
  looseness: 2.3,
  /** A median of slopes is this efficient beside least squares (Sen 1968). */
  efficiency: 0.955,
  /** "Very likely" and "likely" (Hopkins 2017). */
  sure: 0.9,
  likely: 0.75,
} as const;

/** One workout's best set of a lift. */
export interface StrengthPoint {
  workoutId: string;
  at: string;
  day: DateKey;
  kg: number;
  reps: number;
}

export type BodySide = 'left' | 'right';

/** Each workout's best set of a lift, oldest first, one a day. `side`: what that side did, alone or with the other. */
export function strengthPoints(sessions: readonly { day: DateKey; workout: Workout }[], exerciseId: string, ctx: (w: Workout) => StatContext, side: BodySide | null = null): StrengthPoint[] {
  const other = side === 'left' ? 'right' : side === 'right' ? 'left' : null;
  const best = new Map<DateKey, StrengthPoint>();
  for (const { day, workout } of sessions) {
    const c = ctx(workout);
    const facts = c.facts(exerciseId);
    for (const e of workout.exercises) {
      if (e.exerciseId !== exerciseId) continue;
      for (const s of e.sets) {
        const reps = s.values.reps ?? 0;
        if (!s.doneAt || !c.counted.has(s.type) || s.type === other || reps < 1 || reps > STRENGTH.maxReps) continue;
        const load = effectiveLoadKg(s.values, { bodyFraction: facts?.bodyFraction ?? 0, bodyMassKg: c.bodyMassKg });
        if (load == null || load <= 0) continue;
        const kg = e1rmKg(load, reps);
        if (kg > (best.get(day)?.kg ?? 0)) best.set(day, { workoutId: workout.id, at: workout.startedAt, day, kg, reps });
      }
    }
  }
  return [...best.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** More workouts than this and the line goes by each week's best, so light days between heavy ones don't hide where it goes. */
export const ONE_BY_ONE = 12;
export function thinned<P extends { day: DateKey; kg: number }>(points: readonly P[], to: DateKey): P[] {
  if (points.length <= ONE_BY_ONE) return [...points];
  const weeks = new Map<number, P>();
  for (const p of points) {
    const week = Math.floor((dayNumber(to) - dayNumber(p.day)) / 7);
    if (p.kg > (weeks.get(week)?.kg ?? 0)) weeks.set(week, p);
  }
  return [...weeks.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** A lift's line: how far it went from its first to its last day, as ln(1RM), and the points it runs through. */
export interface LiftLine {
  from: DateKey;
  to: DateKey;
  workouts: number;
  /** ln(last ÷ first) along the line. */
  change: number;
  /** The same for one day. */
  perDay: number;
  /** The line's own ends, kg. */
  startKg: number;
  endKg: number;
  /** The estimates it runs through, kg, oldest first. */
  course: number[];
  /** What its workouts strayed from it, and over how many free ones: for the noise that all lifts share. */
  strayed: number;
  free: number;
  /** Its variance for a noise of 1. */
  spread: number;
}

/** Why a lift has no line: too few workouts or days, not done lately, or lower in the last week alone. */
export type NoLine = { why: 'few' | 'stale' | 'light'; workouts: number; first: DateKey; last: DateKey };

export function liftLine(points: readonly StrengthPoint[], today: DateKey): LiftLine | NoLine | null {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  const none = (why: NoLine['why']): NoLine => ({ why, workouts: points.length, first: first.day, last: last.day });
  if (dayNumber(today) - dayNumber(last.day) >= STRENGTH.freshDays) return none('stale');
  const whole = lineThrough(points, today);
  if (!whole) return none('few');
  if (whole.change >= 0) return whole;
  // Without its last week a line may be that much shorter: the whole one is long enough.
  const before = lineThrough(points.filter((p) => dayNumber(last.day) - dayNumber(p.day) >= STRENGTH.lightDays), today, STRENGTH.minDays - STRENGTH.lightDays);
  if (!before) return none('light');
  // The same fall all along is the whole line's; one that the last days made steeper is what it was before them.
  return before.perDay > whole.perDay + 1e-9 ? before : whole;
}

/** The median of the slopes between every two workouts (Theil and Sen), ln(kg) a day: a deload week or a wrong entry can't pull it. */
function slopeOf(points: readonly StrengthPoint[]): number {
  const slopes = points.flatMap((a, i) => points.slice(i + 1).map((b) => Math.log(b.kg / a.kg) / (dayNumber(b.day) - dayNumber(a.day))));
  return median(slopes);
}

function lineThrough(all: readonly StrengthPoint[], today: DateKey, minDays: number = STRENGTH.minDays): LiftLine | null {
  const points = thinned(all, today);
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  const days = dayNumber(last.day) - dayNumber(first.day);
  if (points.length < STRENGTH.minWorkouts || days < minDays) return null;
  const xs = points.map((p) => dayNumber(p.day) - dayNumber(first.day));
  const ys = points.map((p) => Math.log(p.kg));
  const slope = slopeOf(points);
  const start = median(ys.map((y, i) => y - slope * xs[i]!));
  const loose = points.map((p) => (p.reps > STRENGTH.looseAbove ? STRENGTH.looseness : 1));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  return {
    from: first.day,
    to: last.day,
    workouts: all.length,
    change: slope * days,
    perDay: slope,
    startKg: Math.exp(start),
    endKg: Math.exp(start + slope * days),
    course: points.map((p) => p.kg),
    strayed: ys.reduce((a, y, i) => a + ((y - start - slope * xs[i]!) / loose[i]!) ** 2, 0),
    free: points.length - 2,
    spread: (days ** 2 * xs.reduce((a, x, i) => a + ((x - mx) * loose[i]!) ** 2, 0)) / sxx ** 2 / STRENGTH.efficiency,
  };
}

export const isLine = (l: LiftLine | NoLine | null): l is LiftLine => l !== null && 'change' in l;

/** How much this user's estimates differ from one workout to the next: the published figure, and their own more and more as workouts come in. */
export function noiseOf(lines: readonly LiftLine[]): { variance: number; df: number } {
  const own = lines.reduce((a, l) => ({ strayed: a.strayed + l.strayed, free: a.free + l.free }), { strayed: 0, free: 0 });
  const df = STRENGTH.noiseWorth + own.free;
  return { variance: (STRENGTH.noiseWorth * STRENGTH.noise ** 2 + own.strayed) / df, df };
}

export interface LiftPart {
  exerciseId: string;
  /** The part of the lift's work that the muscle does (0–1). */
  share: number;
  line: LiftLine;
}

export interface StrengthReading {
  /** The chance that it went up (0–1): the body's colour. */
  up: number;
  /** How far, as a share (+0.06 is 6% stronger). */
  change: number;
  lifts: LiftPart[];
}

export type Verdict = 'up' | 'likely up' | 'unclear' | 'likely down' | 'down';
export function verdictOf(up: number): Verdict {
  const down = 1 - up;
  if (up >= STRENGTH.sure) return 'up';
  if (down >= STRENGTH.sure) return 'down';
  return up >= STRENGTH.likely ? 'likely up' : down >= STRENGTH.likely ? 'likely down' : 'unclear';
}

/** Several lifts as one: each counts by the part the muscle does in it and by how well its line is known. */
export function readingOf(parts: readonly LiftPart[], noise: { variance: number; df: number }): StrengthReading | null {
  if (!parts.length) return null;
  const weights = parts.map((p) => p.share / (noise.variance * p.line.spread));
  const all = weights.reduce((a, b) => a + b, 0);
  const change = parts.reduce((a, p, i) => a + weights[i]! * p.line.change, 0) / all;
  const variance = parts.reduce((a, p, i) => a + weights[i]! ** 2 * noise.variance * p.line.spread, 0) / all ** 2;
  return { up: studentTCdf(change / Math.sqrt(variance), noise.df), change: Math.expm1(change), lifts: [...parts].sort((a, b) => b.share - a.share || a.exerciseId.localeCompare(b.exerciseId)) };
}

/** Those that do at least an even part among `shares`: what is trained in passing says nothing of itself. */
function mainOf<K>(shares: ReadonlyMap<K, number>): Map<K, number> {
  const worked = [...shares].filter(([, v]) => v > 0);
  const even = worked.reduce((a, [, v]) => a + v, 0) / worked.length;
  return new Map(worked.filter(([, v]) => v >= even - 1e-6));
}

/** The groups a lift says something about, and in each the muscles, with their part of the lift. */
export function mainMuscles(muscles: readonly { slug: string; share: number }[]): { groups: Map<string, number>; leaves: Map<MuscleSlug, number> } {
  const leaves = new Map<MuscleSlug, number>();
  const groups = new Map<string, number>();
  for (const m of muscles) {
    const ids = leavesOfShareSlug(m.slug);
    for (const id of ids) {
      leaves.set(id, (leaves.get(id) ?? 0) + m.share / ids.length);
      const g = topLevelGroupIdOf(id);
      groups.set(g, (groups.get(g) ?? 0) + m.share / ids.length);
    }
  }
  const mainGroups = mainOf(groups);
  const mainLeaves = new Map<MuscleSlug, number>();
  for (const g of mainGroups.keys()) for (const [id, v] of mainOf(new Map([...leaves].filter(([slug]) => topLevelGroupIdOf(slug) === g)))) mainLeaves.set(id, v);
  return { groups: mainGroups, leaves: mainLeaves };
}

/** A lift that trains a muscle but has no line yet. */
export interface Waiting extends NoLine {
  exerciseId: string;
}

export interface MuscleStrength {
  /** Per muscle and side: null until a lift says something. */
  muscles: Map<MuscleSlug, Record<BodySide, StrengthReading | null>>;
  /** Per group, both sides together; only those with a reading. */
  groups: Map<string, StrengthReading>;
  /** Per group and per muscle, the lifts still without a line, the nearest to one first. */
  waiting: Map<string, Waiting[]>;
  /** With no reading at all: the first day one can come, if a lift is done again by then. */
  first: DateKey | null;
}

/** Every muscle's reading from the workouts of a range that ends today. */
export function muscleStrength(sessions: readonly { day: DateKey; workout: Workout }[], ctx: (w: Workout) => StatContext, today: DateKey): MuscleStrength {
  const latest = sessions.reduce<Workout | null>((a, s) => (!a || s.workout.startedAt > a.startedAt ? s.workout : a), null);
  const out: MuscleStrength = { muscles: new Map(), groups: new Map(), waiting: new Map(), first: null };
  if (!latest) return out;
  const facts = ctx(latest).facts;
  const ids = [...new Set(sessions.flatMap((s) => s.workout.exercises.map((e) => e.exerciseId)))];
  const lifts = ids.flatMap((exerciseId) => {
    const main = mainMuscles(facts(exerciseId)?.muscles ?? []);
    const both = liftLine(strengthPoints(sessions, exerciseId, ctx), today);
    if (!both || !main.groups.size) return [];
    const sided = sessions.some((s) => s.workout.exercises.some((e) => e.exerciseId === exerciseId && e.sets.some((x) => x.doneAt && (x.type === 'left' || x.type === 'right'))));
    const of = (side: BodySide) => (sided ? liftLine(strengthPoints(sessions, exerciseId, ctx, side), today) : both);
    return [{ exerciseId, main, both, left: of('left'), right: of('right') }];
  });
  const noise = noiseOf(lifts.flatMap((l) => (isLine(l.both) ? [l.both] : [])));
  const read = (line: (l: (typeof lifts)[number]) => LiftLine | NoLine | null, share: (l: (typeof lifts)[number]) => number | undefined) =>
    readingOf(
      lifts.flatMap((l) => {
        const [s, at] = [share(l), line(l)];
        return s && isLine(at) ? [{ exerciseId: l.exerciseId, share: s, line: at }] : [];
      }),
      noise,
    );
  const wait = (key: string, l: (typeof lifts)[number]) => {
    if (isLine(l.both)) return;
    const list = out.waiting.get(key) ?? out.waiting.set(key, []).get(key)!;
    list.push({ exerciseId: l.exerciseId, ...l.both });
    list.sort((a, b) => b.workouts - a.workouts || a.first.localeCompare(b.first));
  };
  for (const l of lifts) {
    for (const g of l.main.groups.keys()) wait(g, l);
    for (const m of l.main.leaves.keys()) wait(m, l);
  }
  for (const g of new Set(lifts.flatMap((l) => [...l.main.groups.keys()]))) {
    const r = read((l) => l.both, (l) => l.main.groups.get(g));
    if (r) out.groups.set(g, r);
  }
  for (const m of new Set(lifts.flatMap((l) => [...l.main.leaves.keys()]))) {
    const side = (s: BodySide) => read((l) => l[s], (l) => l.main.leaves.get(m));
    const sides = { left: side('left'), right: side('right') };
    if (sides.left || sides.right) out.muscles.set(m, sides);
  }
  if (!out.groups.size)
    for (const l of lifts) {
      if (isLine(l.both) || l.both.why !== 'few') continue;
      const long = addDays(l.both.first, STRENGTH.minDays);
      // At most one workout a day, and one of them at the far end of the line.
      const more = Math.max(STRENGTH.minWorkouts - l.both.workouts, l.both.last < long ? 1 : 0);
      const next = addDays(today, l.both.last === today ? more : Math.max(0, more - 1));
      const day = long > next ? long : next;
      if (!out.first || day < out.first) out.first = day;
    }
  return out;
}
