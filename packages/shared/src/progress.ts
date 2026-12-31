/**
 * Weeks of training, food, sleep and steps (lifestyle X-3, 2.9): the figures Progress and Lifestyle's pages of
 * trends draw, from the finished workouts and from what the shared reads already return (get_nutrition_summary, list_body,
 * list_sleep, a lift's performance series). Pure; nothing derived is stored. Weeks are 7-day blocks
 * ending on the last day shown, so the latest week is always whole.
 */
import { addDays } from './calendar.ts';
import { SLEEP } from './lifestyle-constants.ts';
import { circularSdMin } from './stats.ts';
import { relativeStrength } from './body/trend.ts';
import { addWork, type SideWork } from './muscles/sides.ts';
import { MUSCLE_TOP_LEVEL_GROUP_IDS, muscleSlugLabel } from './muscles/taxonomy.ts';
import { WORKOUT_STATS, muscleStimulus, recordAchievements, stimulusByGroup, workoutLengthMs, type StatContext, type Workout, type WorkoutStatId } from './workout.ts';

export interface Week {
  from: string;
  to: string;
}

/** `count` weeks of 7 days ending on `toDay`, oldest first. */
export function weeksEnding(toDay: string, count: number): Week[] {
  return Array.from({ length: count }, (_, i) => {
    const to = addDays(toDay, -7 * (count - 1 - i));
    return { from: addDays(to, -6), to };
  });
}

const inWeek = (w: Week, day: string) => day >= w.from && day <= w.to;
const mean = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** A day as get_nutrition_summary returns it. */
export interface SummaryDay {
  day: string;
  complete: boolean;
  energyJ: number;
  proteinG: number;
  targetEnergyJ: number | null;
  steps: number | null;
}

export interface DietWeek extends Week {
  /** Complete days counted (D-7: one rule for what counts). */
  completeDays: number;
  /** Mean intake of the complete days. */
  intakeJ: number | null;
  /** Mean energy target of the complete days that had one. */
  targetJ: number | null;
  /** Mean protein of the complete days, g. */
  proteinG: number | null;
  /** Mean protein of the complete days per kg of the trend weight at the week's end (hidden with numbers). */
  proteinPerKg: number | null;
  /** Mean steps of the whole days with a count. */
  steps: number | null;
  stepDays: number;
}

/**
 * Each week's intake against target, protein per kg and steps (2.9 Diet). `trendKgOn`: the weight trend on a day, if any.
 * `today` is still being walked: its count so far is no day's steps, so it joins no mean.
 */
export function weeklyDiet(days: readonly SummaryDay[], weeks: readonly Week[], trendKgOn: (day: string) => number | null, today: string): DietWeek[] {
  return weeks.map((w) => {
    const ds = days.filter((d) => inWeek(w, d.day));
    const complete = ds.filter((d) => d.complete);
    const targets = complete.filter((d) => d.targetEnergyJ != null).map((d) => d.targetEnergyJ!);
    const protein = mean(complete.map((d) => d.proteinG));
    const kg = trendKgOn(w.to);
    const steps = ds.filter((d) => d.steps != null && d.day < today).map((d) => d.steps!);
    return {
      ...w,
      completeDays: complete.length,
      intakeJ: mean(complete.map((d) => d.energyJ)),
      targetJ: mean(targets),
      proteinG: protein,
      proteinPerKg: protein != null && kg ? protein / kg : null,
      steps: mean(steps),
      stepDays: steps.length,
    };
  });
}

/** The trend weight on a day: the last trend point at or before it (the trend is carried between weigh-ins). */
export function trendOn(trend: readonly { day: string; trendKg: number }[]): (day: string) => number | null {
  const sorted = [...trend].sort((a, b) => a.day.localeCompare(b.day));
  return (day) => {
    let v: number | null = null;
    for (const p of sorted) {
      if (p.day > day) break;
      v = p.trendKg;
    }
    return v;
  };
}

/** A night as list_sleep returns it (the fields the weeks need). */
export interface ProgressNight {
  day: string;
  isMain: boolean;
  shown: boolean;
  metrics: { efficiency: number | null; midpointMin: number | null };
  vitals: { vitalId: string; value: number }[];
}

export interface SleepWeek extends Week {
  /** Mean daily total sleep (main plus naps) of the days with sleep. */
  totalSleepS: number | null;
  sleepDays: number;
  /** Mean efficiency of the main nights that have one. */
  efficiency: number | null;
  /** How much the sleep midpoint moved night to night: circular SD of the week's main nights (S-3), minutes. */
  midpointSdMin: number | null;
  /** Mean HRV (RMSSD, ms) of the main nights that have one. */
  hrvMs: number | null;
  nights: number;
}

/** Each week's sleep (2.9 Sleep): daily total, efficiency, regularity and HRV. Only the shown (preferred) nights count. */
export function weeklySleep(nights: readonly ProgressNight[], days: readonly { day: string; totalSleepS: number }[], weeks: readonly Week[]): SleepWeek[] {
  return weeks.map((w) => {
    const mains = nights.filter((n) => n.isMain && n.shown && inWeek(w, n.day));
    const totals = days.filter((d) => inWeek(w, d.day)).map((d) => d.totalSleepS);
    const mids = mains.map((n) => n.metrics.midpointMin).filter((m): m is number => m != null);
    return {
      ...w,
      totalSleepS: mean(totals),
      sleepDays: totals.length,
      efficiency: mean(mains.map((n) => n.metrics.efficiency).filter((e): e is number => e != null)),
      midpointSdMin: mids.length >= 2 ? circularSdMin(mids) : null,
      hrvMs: mean(mains.flatMap((n) => n.vitals.filter((v) => v.vitalId === 'hrv_rmssd').map((v) => v.value))),
      nights: mains.length,
    };
  });
}

/** One point of a lift's estimated 1-rep max (its best set in a session). */
export interface LiftPoint {
  workoutId: string;
  at: string;
  value: number;
}

/**
 * Relative strength (B-5): each session's e1RM divided by the body weight that workout used (its
 * weigh-in at or before its start). Sessions with no body weight are left out, never guessed.
 */
export function relativeSeries(points: readonly LiftPoint[], bodyMassOf: (workoutId: string) => number | null): LiftPoint[] {
  return points.flatMap((p) => {
    const kg = bodyMassOf(p.workoutId);
    return kg ? [{ ...p, value: relativeStrength(p.value, kg) }] : [];
  });
}

/**
 * How each session went for the chosen lifts (S-6): each lift's e1RM against its own
 * previous session, as a share (+0.03 is 3% up), averaged over the chosen lifts the workout had. A
 * lift's first session has nothing to compare with and is left out.
 */
export function sessionChanges(lifts: readonly (readonly LiftPoint[])[]): Map<string, number> {
  const per = new Map<string, number[]>();
  for (const pts of lifts) {
    const ordered = [...pts].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    for (let i = 1; i < ordered.length; i++) {
      const prev = ordered[i - 1]!.value;
      if (prev <= 0) continue;
      const w = ordered[i]!.workoutId;
      (per.get(w) ?? per.set(w, []).get(w)!).push(ordered[i]!.value / prev - 1);
    }
  }
  return new Map([...per].map(([w, xs]) => [w, xs.reduce((a, b) => a + b, 0) / xs.length]));
}

export interface NightAndSession {
  workoutId: string;
  /** Total sleep of the night before the workout (the main sleep ending on its day), s. */
  nightS: number;
  change: number;
}

export interface SleepPerformance {
  points: NightAndSession[];
  /**
   * Sessions after a night short of the user's sleep need against the rest: the mean change of each
   * with its count, only once each side has SLEEP.compareMinEach sessions (the same bar as tag
   * comparisons, S-5: never a claim from a handful). No significance is claimed.
   */
  comparison: { short: { mean: number; n: number }; rested: { mean: number; n: number } } | null;
}

/** Session performance against the night before, with counts (S-6). */
export function sleepVsPerformance(
  sessions: readonly { workoutId: string; day: string }[],
  changes: ReadonlyMap<string, number>,
  nightOn: (day: string) => number | null,
  needS: number | null,
): SleepPerformance {
  const points: NightAndSession[] = [];
  for (const s of sessions) {
    const change = changes.get(s.workoutId);
    const nightS = nightOn(s.day);
    if (change == null || nightS == null) continue;
    points.push({ workoutId: s.workoutId, nightS, change });
  }
  if (needS == null) return { points, comparison: null };
  const short = points.filter((p) => p.nightS < needS).map((p) => p.change);
  const rested = points.filter((p) => p.nightS >= needS).map((p) => p.change);
  const enough = short.length >= SLEEP.compareMinEach && rested.length >= SLEEP.compareMinEach;
  return { points, comparison: enough ? { short: { mean: mean(short)!, n: short.length }, rested: { mean: mean(rested)!, n: rested.length } } : null };
}

// ── Workouts (X-3: history and analysis) ──────────────────────────────────────

/** A finished workout and the lifestyle day it belongs to. */
export interface TrainingSession {
  day: string;
  workout: Workout;
}

/** One week's training: the same totals a workout's recap shows (WORKOUT_STATS), summed over the week's finished workouts. */
export interface TrainingWeek extends Week {
  sessions: number;
  /** Completed sets that count, a left and a right one as one set. */
  sets: number;
  /** Load × reps of those sets, kg (bodyweight sets at the body mass that workout used). */
  volumeKg: number;
  /** The workouts' lengths, start to finish (workoutLengthMs), as Dashboard and a recap show them, ms. */
  durationMs: number;
  /** PRs, as a workout's own card counts them: a set that beat three bests is one (recordAchievements). */
  prs: number;
}

const stat = (id: WorkoutStatId) => WORKOUT_STATS.find((s) => s.id === id)!;

/**
 * Weekly training over `weeks` (lifestyle X-3, "volume, strength and trends over weeks"): sessions,
 * sets, volume, length and PRs per week, each from the definitions the recap uses, so a week is the
 * sum of its workouts' own figures. `ctx` gives each workout's exercise facts and body mass.
 */
export function weeklyTraining(sessions: readonly TrainingSession[], weeks: readonly Week[], ctx: (w: Workout) => StatContext): TrainingWeek[] {
  return weeks.map((wk) => {
    const own = sessions.filter((s) => inWeek(wk, s.day));
    const sum = (f: (s: TrainingSession) => number) => own.reduce((a, s) => a + f(s), 0);
    return {
      ...wk,
      sessions: own.length,
      sets: sum((s) => stat('sets').compute(s.workout, ctx(s.workout))),
      volumeKg: sum((s) => stat('volume').compute(s.workout, ctx(s.workout))),
      durationMs: sum((s) => workoutLengthMs(s.workout)),
      prs: sum((s) => recordAchievements(s.workout.records).length),
    };
  });
}

/** A muscle group's part of the work over a range. */
export interface FocusGroup {
  groupId: string;
  label: string;
  /** Of all the range's work (0–1). */
  share: number;
}

/**
 * Where the work went over a range: the muscle stimulus the body map draws (muscleStimulus, by the
 * exercises' muscle shares), summed over the sessions and rolled into top-level groups, each as its
 * share of the whole, biggest first, and after them every group that had no work.
 */
export function trainingFocus(sessions: readonly TrainingSession[], ctx: (w: Workout) => StatContext): FocusGroup[] {
  const total: Record<string, SideWork> = {};
  for (const s of sessions) for (const [slug, v] of Object.entries(muscleStimulus(s.workout, ctx(s.workout)))) total[slug] = addWork(total[slug], v);
  const groups = stimulusByGroup(total);
  const all = groups.reduce((a, g) => a + g.value, 0);
  if (all <= 0) return [];
  const worked = new Set<string>(groups.map((g) => g.groupId));
  return [
    ...groups.map((g) => ({ groupId: g.groupId, label: g.label, share: g.value / all })),
    ...MUSCLE_TOP_LEVEL_GROUP_IDS.filter((id) => !worked.has(id)).map((id) => ({ groupId: id, label: muscleSlugLabel(id), share: 0 })),
  ];
}
