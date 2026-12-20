/**
 * Sleep metrics (lifestyle S-2, S-3, S-4, S-5; definitions in 2.8). One definition per figure, for
 * every source: a staged wearable night and a manual night (one `asleep` segment) go through the same
 * functions, and a figure the data can't give is absent (null), never zero. Clock figures use the
 * local time at the offset written with the night, so regularity is computed on the clock the user
 * lived by; a night at a different offset from the night before is `travel` and is left out of
 * regularity and social jet lag (counted in totals). Pure; nothing is stored.
 */
import { SLEEP } from '../lifestyle-constants.ts';
import { circularMeanMin, circularSdMin, clockDiffMin, mean, median, sd } from '../stats.ts';
import { SLEEP_STAGES } from './vocab.ts';
import type { SleepSession } from '../db/lifestyle-aggregates.ts';
import { localDay } from '../diet/day.ts';
import { offsetOf } from '../db/time.ts';

export type SleepStage = (typeof SLEEP_STAGES)[number]['id'];
export type VitalId = 'min_hr_5m' | 'hrv_rmssd' | 'respiratory_rate' | 'spo2_avg' | 'spo2_min' | 'skin_temp_delta';

const ASLEEP = new Set<string>(SLEEP_STAGES.filter((s) => s.asleep).map((s) => s.id));
const STAGED = new Set(['light', 'deep', 'rem']);

export interface Segment {
  start: string;
  end: string;
  stage: SleepStage;
}

export interface SleepBlock {
  id: string;
  /** Waking date (end at its offset). */
  day: string;
  startAt: string;
  startOffsetMin: number;
  endAt: string;
  endOffsetMin: number;
  isMain: boolean;
  inBedAt: string | null;
  outOfBedAt: string | null;
  reported: { trySleepAt: string | null; awakenings: number | null; awakeS: number | null };
  segments: readonly Segment[];
  vitals: Partial<Record<VitalId, number>>;
  sourceId: string;
  /** Manual entry (no wearable): one asleep segment. */
  manual: boolean;
}

const ms = (iso: string) => Date.parse(iso);
const sec = (a: number, b: number) => (b - a) / 1000;

/**
 * A stored night as the metrics read it (one rule for list_sleep and friends' summaries): its day is
 * the local date of waking; a manual night is one hand-entered asleep segment from the account's
 * manual source.
 */
export function sleepBlockOf(s: SleepSession, manualSources: ReadonlySet<string>): SleepBlock {
  return {
    id: s.id,
    day: localDay(s.endAt, offsetOf(s.endAt)),
    startAt: s.startAt,
    startOffsetMin: offsetOf(s.startAt),
    endAt: s.endAt,
    endOffsetMin: offsetOf(s.endAt),
    isMain: s.isMain,
    inBedAt: s.inBedAt,
    outOfBedAt: s.outOfBedAt,
    reported: s.reported,
    segments: s.segments,
    vitals: Object.fromEntries(s.vitals.map((v) => [v.vitalId, v.value])),
    sourceId: s.sourceId,
    manual: manualSources.has(s.sourceId) && s.segments.length === 1 && s.segments[0]!.stage === 'asleep',
  };
}

export interface NightMetrics {
  /** Time in bed, s (null without in-bed times). */
  timeInBedS: number | null;
  /** First to last sleep segment. */
  sleepPeriod: { start: string; end: string; s: number } | null;
  /** Total sleep time, s. */
  totalSleepS: number | null;
  /** True when TST is an upper bound (manual night without awake minutes). */
  totalSleepUpTo: boolean;
  latencyS: number | null;
  wasoS: number | null;
  awakenings: number | null;
  efficiency: number | null;
  /** Stage seconds; present only when the source stages (light/deep/REM). */
  stages: { light: number; deep: number; rem: number; awake: number; unstaged: number } | null;
  /** Each stage's share of TST (sleep stages only). */
  stageShares: { light: number; deep: number; rem: number } | null;
  /** Local clock minutes after midnight of sleep start, end and midpoint. */
  startMin: number | null;
  endMin: number | null;
  midpointMin: number | null;
}

/** Minutes after local midnight of an instant at an offset. */
export const localClockMin = (iso: string, offsetMin: number): number => {
  const d = new Date(ms(iso) + offsetMin * 60_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
};

/** Every S-2 figure of one sleep block. */
export function nightMetrics(b: SleepBlock): NightMetrics {
  const segs = [...b.segments].sort((x, y) => ms(x.start) - ms(y.start));
  const sleeps = segs.filter((s) => ASLEEP.has(s.stage));
  const timeInBedS = b.inBedAt && b.outOfBedAt ? sec(ms(b.inBedAt), ms(b.outOfBedAt)) : null;
  if (!sleeps.length)
    return { timeInBedS, sleepPeriod: null, totalSleepS: null, totalSleepUpTo: false, latencyS: null, wasoS: null, awakenings: null, efficiency: null, stages: null, stageShares: null, startMin: null, endMin: null, midpointMin: null };
  const pStart = ms(sleeps[0]!.start);
  const pEnd = Math.max(...sleeps.map((s) => ms(s.end)));
  const periodS = sec(pStart, pEnd);
  const asleepS = sleeps.reduce((a, s) => a + sec(ms(s.start), ms(s.end)), 0);
  const hasAwakeSegments = segs.some((s) => !ASLEEP.has(s.stage) && ms(s.start) < pEnd && ms(s.end) > pStart);
  const awakeInside = segs
    .filter((s) => !ASLEEP.has(s.stage))
    .reduce((a, s) => a + Math.max(0, sec(Math.max(ms(s.start), pStart), Math.min(ms(s.end), pEnd))), 0);

  let totalSleepS: number;
  let totalSleepUpTo = false;
  let wasoS: number | null;
  if (hasAwakeSegments) {
    totalSleepS = asleepS;
    wasoS = awakeInside;
  } else if (b.reported.awakeS != null) {
    totalSleepS = Math.max(0, asleepS - b.reported.awakeS);
    wasoS = b.reported.awakeS;
  } else {
    totalSleepS = asleepS;
    // A wearable that writes gaps between sleep segments: the gaps are awake time.
    const gaps = periodS - asleepS;
    wasoS = b.manual ? null : gaps;
    totalSleepUpTo = b.manual;
  }

  let awakenings: number | null;
  if (hasAwakeSegments) {
    awakenings = 0;
    let runStart: number | null = null;
    let runEnd = 0;
    for (const s of segs) {
      const inside = ms(s.start) >= pStart && ms(s.end) <= pEnd;
      if (!ASLEEP.has(s.stage) && inside) {
        if (runStart != null && ms(s.start) <= runEnd) runEnd = Math.max(runEnd, ms(s.end));
        else {
          if (runStart != null && sec(runStart, runEnd) >= SLEEP.minAwakeningS) awakenings++;
          runStart = ms(s.start);
          runEnd = ms(s.end);
        }
      }
    }
    if (runStart != null && sec(runStart, runEnd) >= SLEEP.minAwakeningS) awakenings++;
  } else awakenings = b.reported.awakenings;

  const tryAt = b.reported.trySleepAt ?? b.inBedAt;
  const latencyS = tryAt ? Math.max(0, sec(ms(tryAt), pStart)) : null;
  const staged = segs.some((s) => STAGED.has(s.stage));
  const stageS = (id: string) => segs.filter((s) => s.stage === id).reduce((a, s) => a + sec(ms(s.start), ms(s.end)), 0);
  const stages = staged ? { light: stageS('light'), deep: stageS('deep'), rem: stageS('rem'), awake: awakeInside, unstaged: stageS('asleep') } : null;
  const stageShares = stages && totalSleepS > 0 ? { light: stages.light / totalSleepS, deep: stages.deep / totalSleepS, rem: stages.rem / totalSleepS } : null;
  const startMin = localClockMin(new Date(pStart).toISOString(), b.startOffsetMin);
  const endMin = localClockMin(new Date(pEnd).toISOString(), b.endOffsetMin);
  const midpointMin = localClockMin(new Date((pStart + pEnd) / 2).toISOString(), b.endOffsetMin);
  return {
    timeInBedS,
    sleepPeriod: { start: new Date(pStart).toISOString(), end: new Date(pEnd).toISOString(), s: periodS },
    totalSleepS,
    totalSleepUpTo,
    latencyS,
    wasoS,
    awakenings,
    efficiency: timeInBedS ? totalSleepS / timeInBedS : null,
    stages,
    stageShares,
    startMin,
    endMin,
    midpointMin,
  };
}

/** The main block of a day: the longest unless the user marked one (2.14). */
export function chooseMain<T extends { startAt: string; endAt: string; mainMarkedByUser?: boolean; isMain?: boolean }>(blocks: readonly T[]): T | null {
  const marked = blocks.find((b) => b.mainMarkedByUser && b.isMain);
  if (marked) return marked;
  let best: T | null = null;
  for (const b of blocks) if (!best || ms(b.endAt) - ms(b.startAt) > ms(best.endAt) - ms(best.startAt)) best = b;
  return best;
}

export interface DayTotal {
  day: string;
  /** Main plus naps. */
  totalSleepS: number;
  upTo: boolean;
  main: SleepBlock | null;
  naps: number;
}

/** Daily totals (S-3 headline): TST of every block waking that day. */
export function dailyTotals(blocks: readonly SleepBlock[]): DayTotal[] {
  const byDay = new Map<string, SleepBlock[]>();
  for (const b of blocks) (byDay.get(b.day) ?? byDay.set(b.day, []).get(b.day)!).push(b);
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, bs]) => {
      const ms = bs.map(nightMetrics);
      return {
        day,
        totalSleepS: ms.reduce((a, m) => a + (m.totalSleepS ?? 0), 0),
        upTo: ms.some((m) => m.totalSleepUpTo),
        main: bs.find((b) => b.isMain) ?? null,
        naps: bs.filter((b) => !b.isMain).length,
      };
    });
}

const inWindow = (day: string, endDay: string, days: number) => {
  const d = Date.parse(`${day}T00:00:00Z`);
  const e = Date.parse(`${endDay}T00:00:00Z`);
  return d <= e && d > e - days * 86_400_000;
};

/** Mean daily total over the days with data in the window ending on `endDay` (7 and 28, S-3). */
export function averageSleep(totals: readonly DayTotal[], endDay: string, days: number): { meanS: number; days: number } | null {
  const xs = totals.filter((t) => inWindow(t.day, endDay, days)).map((t) => t.totalSleepS);
  return xs.length ? { meanS: mean(xs), days: xs.length } : null;
}

/** Sleep debt (S-3): Σ (need − daily total) over the last 7 days with data, with the count used. */
export function sleepDebt(totals: readonly DayTotal[], endDay: string, needS: number): { debtS: number; days: number } {
  const xs = totals.filter((t) => inWindow(t.day, endDay, SLEEP.debtWindowDays));
  return { debtS: xs.reduce((a, t) => a + (needS - t.totalSleepS), 0), days: xs.length };
}

/** The sleep need proposal for an age (NSF 2015). */
export const proposedNeedS = (ageYears: number): number => (ageYears < SLEEP.teenUntilAge ? SLEEP.needTeenS : SLEEP.needAdultS);

/** Main blocks in day order, each marked travel when its offset differs from the previous main block's. */
export function withTravel(blocks: readonly SleepBlock[]): { block: SleepBlock; travel: boolean }[] {
  const mains = blocks.filter((b) => b.isMain).sort((a, b) => a.day.localeCompare(b.day));
  return mains.map((b, i) => ({ block: b, travel: i > 0 && b.endOffsetMin !== mains[i - 1]!.endOffsetMin }));
}

export interface Regularity {
  startSdMin: number;
  endSdMin: number;
  midpointSdMin: number;
  blocks: number;
}

/** Regularity (S-3): circular SD of sleep start, end and midpoint over the last 14 main blocks that aren't travel. */
export function regularity(blocks: readonly SleepBlock[]): Regularity | null {
  const recent = withTravel(blocks)
    .filter((x) => !x.travel)
    .slice(-SLEEP.regularityBlocks)
    .map((x) => nightMetrics(x.block))
    .filter((m) => m.startMin != null);
  if (recent.length < 2) return null;
  return {
    startSdMin: circularSdMin(recent.map((m) => m.startMin!)),
    endSdMin: circularSdMin(recent.map((m) => m.endMin!)),
    midpointSdMin: circularSdMin(recent.map((m) => m.midpointMin!)),
    blocks: recent.length,
  };
}

/**
 * Sleep Regularity Index as Phillips A.J.K. et al. 2017 define it ("Irregular sleep/wake patterns
 * are associated with poorer academic performance…", Sci Rep 7:3216):
 *   SRI = −100 + 200 / (M (N − 1)) × Σ_{j=1..M} Σ_{i=1..N−1} δ(s_{i,j}, s_{i+1,j})
 * where s_{i,j} is asleep or awake at epoch j of day i, M epochs a day, N days, and δ is 1 when the
 * two states match. So 100 is the same state at every pair of moments 24 h apart, 0 is agreement
 * no better than chance, and −100 is the opposite state every time. Epochs are minutes over the
 * 7 days ending on `endDay` (one-minute epochs, as Phillips' 30 s ones but coarser), only when one
 * source wrote a main sleep for each of them; time outside that source's recorded sleep counts as awake.
 */
export function phillipsSri(blocks: readonly SleepBlock[], sourceId: string, endDay: string): number | null {
  const own = blocks.filter((b) => b.sourceId === sourceId);
  const days: string[] = [];
  for (let i = SLEEP.sriDays - 1; i >= 0; i--) days.push(new Date(Date.parse(`${endDay}T00:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10));
  const mains = days.map((d) => own.find((b) => b.day === d && b.isMain));
  if (mains.some((m) => !m)) return null;
  // Noon (local, waking offset) of the day before the first waking day starts the window; each 24 h period holds one night.
  const first = mains[0]!;
  const t0 = Date.parse(`${days[0]}T00:00:00Z`) - 12 * 3_600_000 - first.endOffsetMin * 60_000;
  const minutes = SLEEP.sriDays * 1440;
  const asleep = new Uint8Array(minutes);
  for (const b of own)
    for (const s of b.segments) {
      if (!ASLEEP.has(s.stage)) continue;
      const a = Math.max(0, Math.ceil((ms(s.start) - t0) / 60_000));
      const z = Math.min(minutes, Math.floor((ms(s.end) - t0) / 60_000));
      for (let m = a; m < z; m++) asleep[m] = 1;
    }
  let same = 0;
  const pairs = minutes - 1440;
  for (let m = 0; m < pairs; m++) if (asleep[m] === asleep[m + 1440]) same++;
  return -100 + (200 * same) / pairs;
}

/**
 * The Sleep Regularity Index as Swole reports it (lifestyle 2.8, "SRI (Phillips et al. 2017) …
 * 0–100"): Phillips' value limited to 0–100. Phillips' scale runs −100…100; a negative value (sleep
 * and wake more often opposite than alike 24 h apart, as when nights alternate with daytime sleep)
 * is reported as 0, and every value from 0 to 100 is Phillips' own.
 */
export function sleepRegularityIndex(blocks: readonly SleepBlock[], sourceId: string, endDay: string): number | null {
  const sri = phillipsSri(blocks, sourceId, endDay);
  return sri == null ? null : Math.max(0, sri);
}

/**
 * Social jet lag (S-3): mean sleep midpoint on free days minus on work days over 28 days (minutes;
 * positive = later on free days). Work days are ISO weekdays (Monday = 1) the user set; a night
 * belongs to the weekday it woke on. Travel nights are left out.
 */
export function socialJetLag(blocks: readonly SleepBlock[], workDays: readonly number[], endDay: string): { minutes: number; workNights: number; freeNights: number } | null {
  const work: number[] = [];
  const free: number[] = [];
  for (const { block, travel } of withTravel(blocks)) {
    if (travel || !inWindow(block.day, endDay, SLEEP.socialJetLagWindowDays)) continue;
    const m = nightMetrics(block).midpointMin;
    if (m == null) continue;
    const wd = ((new Date(`${block.day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
    (workDays.includes(wd) ? work : free).push(m);
  }
  if (!work.length || !free.length) return null;
  return { minutes: clockDiffMin(circularMeanMin(free), circularMeanMin(work)), workNights: work.length, freeNights: free.length };
}

// ── recovery signals (S-4) ────────────────────────────────────────────────────

export interface Baseline {
  signal: VitalId | 'total_sleep';
  sourceId: string;
  lastNight: number;
  weekMean: number;
  baselineMean: number;
  baselineSd: number;
  nights: number;
  /** "within your normal", or outside it. */
  verdict: 'within' | 'lower' | 'higher';
}

/**
 * One signal of one source against the user's own normal: the 7-night mean (HRV as ln RMSSD)
 * against the mean ± 1 SD of up to 60 earlier nights (last night left out), at least 14.
 * `nights` must be one source's, in day order.
 */
export function baseline(signal: Baseline['signal'], sourceId: string, nights: readonly { day: string; value: number }[]): Baseline | null {
  const sorted = [...nights].sort((a, b) => a.day.localeCompare(b.day));
  if (sorted.length < 2) return null;
  const tf = (v: number) => (signal === 'hrv_rmssd' ? Math.log(v) : v);
  const last = sorted[sorted.length - 1]!;
  const base = sorted.slice(0, -1).slice(-SLEEP.baselineNights).map((n) => tf(n.value));
  if (base.length < SLEEP.baselineMinNights) return null;
  const week = sorted.slice(-SLEEP.baselineCompareNights).map((n) => tf(n.value));
  const m = mean(base);
  const s = sd(base);
  const wm = mean(week);
  const verdict = wm < m - SLEEP.baselineBandSd * s ? 'lower' : wm > m + SLEEP.baselineBandSd * s ? 'higher' : 'within';
  const back = (v: number) => (signal === 'hrv_rmssd' ? Math.exp(v) : v);
  return { signal, sourceId, lastNight: last.value, weekMean: back(wm), baselineMean: back(m), baselineSd: s, nights: base.length, verdict };
}

// ── what affects sleep (S-5) ──────────────────────────────────────────────────

export type AutoTag = 'late_caffeine' | 'alcohol' | 'late_meal' | 'late_training';

/** The automatic tags of a night, each rule shown on the tag (2.8). */
export function automaticTags(
  sleepStart: string,
  food: readonly { at: string; caffeineMg: number | null; alcoholG: number | null }[],
  workoutEnds: readonly string[],
): AutoTag[] {
  const t = ms(sleepStart);
  const within = (at: string, span: number) => ms(at) <= t && ms(at) >= t - span;
  const tags: AutoTag[] = [];
  if (food.some((f) => (f.caffeineMg ?? 0) > 0 && within(f.at, SLEEP.tagCaffeineMs))) tags.push('late_caffeine');
  if (food.some((f) => (f.alcoholG ?? 0) > 0 && within(f.at, SLEEP.tagAlcoholMs))) tags.push('alcohol');
  if (food.some((f) => within(f.at, SLEEP.tagMealMs))) tags.push('late_meal');
  if (workoutEnds.some((e) => within(e, SLEEP.tagTrainingMs))) tags.push('late_training');
  return tags;
}

/** A night's tags: automatic ones the user didn't remove, plus the ones they added. */
export function effectiveTags(auto: readonly string[], user: readonly { tagId: string; state: 'added' | 'removed' }[]): string[] {
  const removed = new Set(user.filter((u) => u.state === 'removed').map((u) => u.tagId));
  return [...new Set([...auto.filter((a) => !removed.has(a)), ...user.filter((u) => u.state === 'added').map((u) => u.tagId)])];
}

export interface TagComparison {
  tag: string;
  metric: string;
  taggedMean: number;
  untaggedMean: number;
  /** tagged − untagged. */
  difference: number;
  tagged: number;
  untagged: number;
}

/**
 * Simple comparisons (S-5): difference of means for nights with and without a tag in the last 56
 * days, only with 6 of each and after 4 weeks of data. Worded "on average, on those nights"; no
 * significance claims.
 */
export function compareTag(
  nights: readonly { day: string; tags: readonly string[]; values: Record<string, number | null> }[],
  tag: string,
  metric: string,
  endDay: string,
): TagComparison | null {
  const days = nights.map((n) => n.day).sort();
  if (!days.length || Date.parse(`${endDay}T00:00:00Z`) - Date.parse(`${days[0]}T00:00:00Z`) < SLEEP.compareAfterDays * 86_400_000) return null;
  const recent = nights.filter((n) => inWindow(n.day, endDay, SLEEP.compareWindowDays) && n.values[metric] != null);
  const t = recent.filter((n) => n.tags.includes(tag)).map((n) => n.values[metric]!);
  const u = recent.filter((n) => !n.tags.includes(tag)).map((n) => n.values[metric]!);
  if (t.length < SLEEP.compareMinEach || u.length < SLEEP.compareMinEach) return null;
  return { tag, metric, taggedMean: mean(t), untaggedMean: mean(u), difference: mean(t) - mean(u), tagged: t.length, untagged: u.length };
}

/** Manual entry prefill (2.14): median local sleep start and end of the last 14 manual nights (minutes after midnight). */
export function manualPrefill(blocks: readonly SleepBlock[]): { startMin: number; endMin: number } | null {
  const manual = blocks.filter((b) => b.manual).sort((a, b) => a.day.localeCompare(b.day)).slice(-SLEEP.prefillNights);
  if (!manual.length) return null;
  // Measured from noon, so a median across midnight stays on the right side of it.
  const fromNoon = (m: number) => (m + 720) % 1440;
  const back = (m: number) => (m + 720) % 1440;
  return {
    startMin: back(median(manual.map((b) => fromNoon(localClockMin(b.startAt, b.startOffsetMin))))),
    endMin: back(median(manual.map((b) => fromNoon(localClockMin(b.endAt, b.endOffsetMin))))),
  };
}
