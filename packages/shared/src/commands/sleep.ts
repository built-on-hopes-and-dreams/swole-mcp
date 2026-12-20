/**
 * Sleep commands (lifestyle S-1…S-6, 2.8, 2.11). A night is a session with segments (a manual night
 * is one `asleep` segment from falling asleep to waking), optional in-bed and reported times, vitals
 * with their method, and the user's tags. Its day is the waking date at the waking offset. The main
 * sleep of a day is the longest of one source unless the user marked another. Every figure in
 * list_sleep is computed at read time by the shared metric functions; nothing derived is stored.
 */
import { z } from 'zod';
import { addDays, dayNumber } from '../calendar.ts';
import { textInput } from '../db/limits.ts';
import type { BaseTx } from '../db/tx.ts';
import type { SleepSession } from '../db/lifestyle-aggregates.ts';
import { isoAtOffset, offsetOf } from '../db/time.ts';
import { SLEEP } from '../lifestyle-constants.ts';
import { ageOnDay } from '../profile.ts';
import {
  automaticTags,
  averageSleep,
  baseline,
  compareTag,
  dailyTotals,
  effectiveTags,
  nightMetrics,
  proposedNeedS,
  regularity,
  sleepDebt,
  sleepRegularityIndex,
  sleepBlockOf,
  socialJetLag,
  type SleepBlock,
  type VitalId,
} from '../sleep/metrics.ts';
import { SLEEP_STAGES, SLEEP_TAGS, SLEEP_VITALS } from '../sleep/vocab.ts';
import { preferredSleep, rankFor } from '../sources.ts';
import { ISSUED_AT_SKEW_MS } from '../sync.ts';
import { happenedAt, isoTime } from './data.ts';
import { CommandError, checkVersion, defineCommand, found, idempotencyKeySchema, noticeSchema, optionalVersionSchema } from './define.ts';
import { dayOf, entryNutrients, manualSourceId, revisionsFor } from './lifestyle-data.ts';

const writes = { actors: ['app', 'agent'] as const, runsOn: 'both' as const, scopes: ['write:sleep'] as const };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const destructive = { ...write, destructiveHint: true };
const doneOut = z.object({ notices: z.array(noticeSchema) });
const day = z.iso.date();

const stageIds = SLEEP_STAGES.map((s) => s.id) as [string, ...string[]];
const userTagIds = SLEEP_TAGS.map((t) => t.id) as [string, ...string[]];
const vitalIds = SLEEP_VITALS.map((v) => v.id) as [VitalId, ...VitalId[]];
/** A session at most this long: two sleep periods merged by mistake are refused. */
const SESSION_MAX_MS = 24 * 3_600_000;

const segmentInput = z.strictObject({ start: isoTime, end: isoTime, stage: z.enum(stageIds) });
const vitalInput = z.strictObject({ vitalId: z.enum(vitalIds), value: z.number() });

const sessionFields = {
  inBedAt: isoTime.nullable().optional().describe('Got into bed (optional).'),
  outOfBedAt: isoTime.nullable().optional().describe('Got out of bed (optional).'),
  trySleepAt: isoTime.nullable().optional().describe('Started trying to sleep (optional; latency counts from here).'),
  awakenings: z.number().int().min(0).max(200).nullable().optional(),
  awakeS: z.number().int().min(0).max(86400).nullable().optional().describe('Seconds awake after first falling asleep, when there are no awake segments.'),
  segments: z.array(segmentInput).max(2000).optional().describe('Stages over the night (a wearable). Leave out for a manual night: one asleep segment from start to end.'),
  vitals: z.array(vitalInput).max(SLEEP_VITALS.length).optional().describe('Overnight vitals the source reported: min_hr_5m (bpm), hrv_rmssd (ms), respiratory_rate (/min), spo2_avg and spo2_min (0–1), skin_temp_delta (K).'),
  tags: z.array(z.enum(userTagIds)).max(SLEEP_TAGS.length).optional().describe('Tags you add to the night (automatic ones are worked out by Swole).'),
};

function checkTimes(tx: BaseTx, s: Pick<SleepSession, 'startAt' | 'endAt' | 'inBedAt' | 'outOfBedAt' | 'segments'>) {
  const start = Date.parse(s.startAt);
  const end = Date.parse(s.endAt);
  if (end <= start) throw new CommandError('invalid', 'It ends before it starts', { path: ['endAt'] });
  if (end - start > SESSION_MAX_MS) throw new CommandError('invalid', 'A sleep lasts at most 24 hours', { path: ['endAt'] });
  if (end > Date.parse(tx.now) + ISSUED_AT_SKEW_MS) throw new CommandError('invalid', `It ends in the future (now is ${tx.now})`, { path: ['endAt'] });
  if (s.inBedAt && s.outOfBedAt && Date.parse(s.outOfBedAt) <= Date.parse(s.inBedAt)) throw new CommandError('invalid', 'Out of bed before into bed', { path: ['outOfBedAt'] });
  const segs = [...s.segments].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  for (const [i, g] of segs.entries()) {
    if (Date.parse(g.end) <= Date.parse(g.start)) throw new CommandError('invalid', 'A segment ends before it starts', { path: ['segments', i] });
    if (Date.parse(g.start) < start || Date.parse(g.end) > end) throw new CommandError('invalid', 'Every segment lies within the sleep', { path: ['segments', i] });
    if (i > 0 && Date.parse(g.start) < Date.parse(segs[i - 1]!.end)) throw new CommandError('invalid', 'Segments overlap', { path: ['segments', i] });
  }
}

const vitalRange: Record<VitalId, [number, number]> = {
  min_hr_5m: [20, 250],
  hrv_rmssd: [1, 500],
  respiratory_rate: [4, 60],
  spo2_avg: [0.5, 1],
  spo2_min: [0.5, 1],
  skin_temp_delta: [-10, 10],
};

/**
 * Marks the main sleep of each touched day for one source: the session the user marked, else the
 * longest. Other sessions are unmarked first (one main per day and source is a unique index).
 */
async function settleMain(tx: BaseTx, session: SleepSession, prev: SleepSession | null): Promise<boolean> {
  const days = new Set([dayOf(session.endAt), ...(prev ? [dayOf(prev.endAt)] : [])]);
  const others: SleepSession[] = [];
  for (const d of days) for (const s of await tx.aggregates('sleep_session', { day: d, source_id: session.sourceId })) if (s.id !== session.id) others.push(s);
  const len = (s: SleepSession) => Date.parse(s.endAt) - Date.parse(s.startAt);
  const forDay = (d: string, list: SleepSession[]) => {
    const marked = list.find((s) => s.mainMarkedByUser && s.isMain);
    return marked ?? [...list].sort((a, b) => len(b) - len(a) || a.id.localeCompare(b.id))[0] ?? null;
  };
  const mains = new Set<string>();
  for (const d of days) {
    const list = [...others.filter((s) => dayOf(s.endAt) === d), ...(dayOf(session.endAt) === d ? [session] : [])];
    const m = forDay(d, list);
    if (m) mains.add(m.id);
  }
  for (const o of others) if (o.isMain && !mains.has(o.id)) await tx.put('sleep_session', o, { ...o, isMain: false, mainMarkedByUser: false });
  await tx.put('sleep_session', prev, { ...session, isMain: mains.has(session.id) });
  for (const o of others) if (!o.isMain && mains.has(o.id)) await tx.put('sleep_session', o, { ...o, isMain: true });
  return mains.has(session.id);
}

function sessionFrom(tx: BaseTx, base: SleepSession | null, input: z.infer<z.ZodObject<typeof sessionFields>> & { startAt?: string; endAt?: string; main?: boolean }, id: string, sourceId: string): SleepSession {
  const startAt = input.startAt ?? base!.startAt;
  const endAt = input.endAt ?? base!.endAt;
  const manualSegments = [{ start: new Date(startAt).toISOString(), end: new Date(endAt).toISOString(), stage: 'asleep' as const }];
  const timesMoved = input.startAt != null || input.endAt != null;
  const segments = input.segments
    ? input.segments.map((g) => ({ start: new Date(g.start).toISOString(), end: new Date(g.end).toISOString(), stage: g.stage as SleepSession['segments'][number]['stage'] }))
    : base && !timesMoved
      ? base.segments
      : manualSegments;
  const pick = <T>(v: T | undefined, b: T) => (v !== undefined ? v : b);
  for (const [i, v] of (input.vitals ?? []).entries()) {
    const [lo, hi] = vitalRange[v.vitalId];
    if (v.value < lo || v.value > hi) throw new CommandError('invalid', `${v.vitalId} must be ${lo}–${hi}`, { path: ['vitals', i, 'value'] });
  }
  const userTags = input.tags ? input.tags.map((t) => ({ tagId: t, state: 'added' as const })) : (base?.tags.filter((t) => t.state === 'added') ?? []);
  const removed = base?.tags.filter((t) => t.state === 'removed' && !userTags.some((u) => u.tagId === t.tagId)) ?? [];
  return {
    id,
    startAt,
    endAt,
    isMain: base?.isMain ?? true,
    mainMarkedByUser: input.main != null ? input.main : (base?.mainMarkedByUser ?? false),
    inBedAt: pick(input.inBedAt, base?.inBedAt ?? null),
    outOfBedAt: pick(input.outOfBedAt, base?.outOfBedAt ?? null),
    reported: {
      trySleepAt: pick(input.trySleepAt, base?.reported.trySleepAt ?? null),
      awakenings: pick(input.awakenings, base?.reported.awakenings ?? null),
      awakeS: pick(input.awakeS, base?.reported.awakeS ?? null),
    },
    segments,
    vitals: input.vitals ? input.vitals.map((v) => ({ vitalId: v.vitalId, value: v.value, method: 'source_reported' as const })) : (base?.vitals ?? []),
    tags: [...userTags, ...removed],
    sourceId,
    externalId: base?.externalId ?? null,
  };
}

export const logSleep = defineCommand({
  name: 'log_sleep',
  title: 'Log sleep',
  description:
    'Logs a sleep (a night or a nap): fell asleep (startAt) and woke up (endAt), ISO with offsets; the waking date at the waking offset is its day. Optional in-bed times, when they started trying to sleep, awakenings and seconds awake, stage segments, overnight vitals and tags. The longest sleep of a day is the main one unless `main` marks this one.',
  ...writes,
  input: z.strictObject({ startAt: isoTime, endAt: isoTime, main: z.boolean().optional().describe('Mark this as the day’s main sleep (shift work, split sleep).'), ...sessionFields, idempotencyKey: idempotencyKeySchema }),
  output: z.object({ sleep: z.object({ id: z.string(), version: z.string(), day: z.string(), isMain: z.boolean() }), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const id = tx.uuid();
    const s = sessionFrom(tx, null, input, id, await manualSourceId(tx));
    checkTimes(tx, s);
    if (input.main) s.isMain = true;
    const isMain = await settleMain(tx, s, null);
    return { sleep: { id, version: tx.newVersion('sleep_session', { id }), day: dayOf(s.endAt), isMain }, notices: [] };
  },
});

async function sleepToChange(tx: BaseTx, id: string, version: string | undefined) {
  const s = found(await tx.aggregate('sleep_session', { id }), 'sleep_session', id, ['sleepId']);
  await checkVersion(tx, 'sleep_sessions', { id }, version, 'sleep_session');
  return s;
}

export const updateSleep = defineCommand({
  name: 'update_sleep',
  title: 'Change a sleep',
  description: 'Changes a sleep: times, main, in-bed and reported values, segments, vitals or your tags. Only what is sent changes. `removeTags` takes automatic tags off this night.',
  ...writes,
  input: z.strictObject({
    sleepId: z.uuid(),
    version: optionalVersionSchema,
    startAt: isoTime.optional(),
    endAt: isoTime.optional(),
    main: z.boolean().optional(),
    ...sessionFields,
    removeTags: z.array(z.enum(SLEEP_TAGS.filter((t) => t.automatic).map((t) => t.id) as [string, ...string[]])).max(4).optional(),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const cur = await sleepToChange(tx, input.sleepId, input.version);
    const next = sessionFrom(tx, cur, input, cur.id, cur.sourceId);
    if (input.removeTags) next.tags = [...next.tags.filter((t) => !input.removeTags!.includes(t.tagId)), ...input.removeTags.map((t) => ({ tagId: t, state: 'removed' as const }))];
    checkTimes(tx, next);
    if (input.main === true) next.isMain = true;
    await settleMain(tx, next, cur);
    return { notices: [] };
  },
});

export const deleteSleep = defineCommand({
  name: 'delete_sleep',
  title: 'Delete a sleep',
  description: 'Deletes a sleep. Another sleep of that day becomes the main one.',
  ...writes,
  input: z.strictObject({ sleepId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: destructive,
  async run(input, tx) {
    const cur = await sleepToChange(tx, input.sleepId, input.version);
    tx.delete('sleep_sessions', { id: cur.id });
    if (cur.isMain) {
      const rest = (await tx.aggregates('sleep_session', { day: dayOf(cur.endAt), source_id: cur.sourceId })).filter((s) => s.id !== cur.id);
      const longest = rest.sort((a, b) => Date.parse(b.endAt) - Date.parse(b.startAt) - (Date.parse(a.endAt) - Date.parse(a.startAt)))[0];
      if (longest) await tx.put('sleep_session', longest, { ...longest, isMain: true });
    }
    return { notices: [] };
  },
});

// ── check-ins ─────────────────────────────────────────────────────────────────

const score = z.number().int().min(1).max(5);

export const logSleepCheckin = defineCommand({
  name: 'log_sleep_checkin',
  title: 'Morning check-in',
  description:
    "How rested (1–5) and sleep quality (1–5) this morning (or an earlier `day`), with optional tags and a note. `at` is when the user answered, with their UTC offset (required: its local date is the check-in's day unless `day` names an earlier one). One per day: a second replaces the first.",
  ...writes,
  input: z.strictObject({ at: happenedAt('When the user answered'), day: day.optional().describe('An earlier day this check-in is for. Default: the local date of `at`.'), rested: score, quality: score, tags: z.array(z.enum(userTagIds)).max(SLEEP_TAGS.length).default([]), note: textInput('sleep_checkins', 'note').default(''), idempotencyKey: idempotencyKeySchema }),
  output: z.object({ day: z.string(), version: z.string(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    if (Date.parse(input.at) > Date.parse(tx.now) + ISSUED_AT_SKEW_MS) throw new CommandError('invalid', `It is in the future (now is ${tx.now})`, { path: ['at'] });
    const today = dayOf(input.at);
    const d = input.day ?? today;
    if (d > today) throw new CommandError('invalid', `It is after the day of \`at\` (${today})`, { path: ['day'] });
    const off = offsetOf(input.at);
    // The check-in's time lies on its day (a CHECK): when it was answered, or local noon of an earlier day at the same offset.
    const at = d === today ? input.at : isoAtOffset(new Date(Date.parse(`${d}T12:00:00Z`) - off * 60_000).toISOString(), off);
    const cur = await tx.aggregate('sleep_checkin', { day: d });
    await tx.put('sleep_checkin', cur, { day: d, at: cur?.at ?? at, rested: input.rested, quality: input.quality, note: input.note, tags: [...new Set(input.tags)].sort() });
    return { day: d, version: tx.newVersion(), notices: [] };
  },
});

export const deleteSleepCheckin = defineCommand({
  name: 'delete_sleep_checkin',
  title: 'Delete a check-in',
  description: 'Deletes a day’s morning check-in.',
  ...writes,
  input: z.strictObject({ day, version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: destructive,
  async run(input, tx) {
    found(await tx.aggregate('sleep_checkin', { day: input.day }), 'sleep_checkin', input.day, ['day']);
    await checkVersion(tx, 'sleep_checkins', { day: input.day }, input.version, 'sleep_checkin');
    tx.delete('sleep_checkins', { day: input.day });
    return { notices: [] };
  },
});

// ── reading sleep ─────────────────────────────────────────────────────────────

const LIST_MAX_DAYS = 92;
/** How far back list_sleep reads for baselines (60 nights) and comparisons (56 days), beyond the range asked. */
const LOOKBACK_DAYS = SLEEP.baselineNights + 30;

export const listSleep = defineCommand({
  name: 'list_sleep',
  title: 'List sleep',
  description:
    'Nights in a range (at most 92 days; when two sources report one night, the preferred source’s night counts and the other comes with shown: false), each with its figures where the data allows (time in bed, total sleep, latency, awake after falling asleep, awakenings, efficiency, stages, start, end and midpoint, vitals), its tags (automatic ones from food, caffeine, alcohol and workouts, plus yours) and the check-in; daily totals (main plus naps); 7- and 28-day averages; sleep debt against the need; regularity (circular SD of start, end, midpoint) and the Sleep Regularity Index when one source recorded every night; social jet lag; each vital and total sleep against the user’s own normal (7-night mean vs 60 earlier nights, per source); and tag comparisons once there is enough data. Absent figures are absent, never zero. Durations in s, clock times in minutes after local midnight.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['read:health'],
  input: z.strictObject({ fromDay: day, toDay: day }),
  output: z.object({
    nights: z.array(z.unknown()),
    days: z.array(z.object({ day: z.string(), totalSleepS: z.number(), upTo: z.boolean(), naps: z.number() })),
    averages: z.object({ week: z.object({ meanS: z.number(), days: z.number() }).nullable(), month: z.object({ meanS: z.number(), days: z.number() }).nullable() }),
    needS: z.number().nullable(),
    debt: z.object({ debtS: z.number(), days: z.number() }).nullable(),
    regularity: z.unknown().nullable(),
    sleepRegularityIndex: z.number().nullable().describe('Phillips et al. 2017 Sleep Regularity Index over the 7 days ending toDay, limited to 0–100: Phillips’ scale is −100…100, and a negative value is reported as 0.'),
    socialJetLag: z.unknown().nullable(),
    baselines: z.array(z.unknown()),
    comparisons: z.array(z.unknown()),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(input, tx) {
    if (input.toDay < input.fromDay) throw new CommandError('invalid', 'toDay is before fromDay', { path: ['toDay'] });
    if (dayNumber(input.toDay) - dayNumber(input.fromDay) >= LIST_MAX_DAYS) throw new CommandError('invalid', `At most ${LIST_MAX_DAYS} days`, { path: ['toDay'] });
    const from = addDays(input.fromDay, -LOOKBACK_DAYS);
    const [sessions, checkins, sources, settings, profile, foods, workouts] = await Promise.all([
      tx.aggregateList('sleep_session', { day: { gte: from, lte: input.toDay } }, [['end_at', 'asc'], ['id', 'asc']]),
      tx.aggregates('sleep_checkin', { day: { gte: input.fromDay, lte: input.toDay } }),
      tx.select('data_sources', {}),
      tx.aggregate('lifestyle_settings', {}),
      tx.aggregate('profile', {}),
      tx.aggregates('food_entry', { day: { gte: addDays(from, -1), lte: input.toDay } }),
      tx.select('workouts', { day: { gte: addDays(from, -1), lte: input.toDay }, ended_at: { ne: null } }),
    ]);
    const manualSources = new Set(sources.filter((s) => s.kind === 'manual').map((s) => s.id));
    const all: SleepBlock[] = sessions.map(({ value: s }) => sleepBlockOf(s, manualSources));
    // One truth per night (principle 8): of two sources reporting one night, the preferred one's counts;
    // the other is returned with shown: false. Baselines stay per source.
    const rank = rankFor('sleep', settings?.sourcePreferences ?? [], [...sources].sort((a, b) => Number(a.seq) - Number(b.seq)).map((x) => ({ id: String(x.id), kind: String(x.kind) })));
    const shownIds = new Set(preferredSleep(all, rank).shown.map((b) => b.id));
    const blocks = all.filter((b) => shownIds.has(b.id));
    const revs = await revisionsFor(tx, foods.flatMap((e) => (e.food ? [e.food] : [])));
    const foodTimes = foods.map((e) => {
      const n = entryNutrients(e, revs);
      return { at: e.at, caffeineMg: n.caffeine_mg ?? null, alcoholG: n.alcohol_g ?? null };
    });
    const workoutEnds = workouts.map((w) => String(w.ended_at));
    const nightTags = new Map(
      sessions.map(({ value: s }) => {
        const m = nightMetrics(all.find((b) => b.id === s.id)!);
        const auto = m.sleepPeriod ? automaticTags(m.sleepPeriod.start, foodTimes, workoutEnds) : [];
        return [s.id, effectiveTags(auto, s.tags)];
      }),
    );
    const inRange = (d: string) => d >= input.fromDay && d <= input.toDay;
    const totals = dailyTotals(blocks);
    const age = profile?.birthDate ? ageOnDay(profile.birthDate, input.toDay) : null;
    const needS = settings?.sleepNeedS ?? (age != null ? proposedNeedS(age) : null);
    const mainSources = blocks.filter((b) => b.isMain && b.day === input.toDay).map((b) => b.sourceId);
    // Baselines per source and signal: each night's value of the main sleep (2.8).
    const baselines = [];
    const bySource = new Map<string, SleepBlock[]>();
    for (const b of all) if (b.isMain && b.day <= input.toDay) (bySource.get(b.sourceId) ?? bySource.set(b.sourceId, []).get(b.sourceId)!).push(b);
    for (const [sourceId, list] of bySource) {
      for (const v of vitalIds) {
        const nights = list.filter((b) => b.vitals[v] != null).map((b) => ({ day: b.day, value: b.vitals[v]! }));
        const bl = baseline(v, sourceId, nights);
        if (bl) baselines.push(bl);
      }
      const tst = list.map((b) => ({ day: b.day, value: nightMetrics(b).totalSleepS })).filter((n): n is { day: string; value: number } => n.value != null);
      const bl = baseline('total_sleep', sourceId, tst);
      if (bl) baselines.push(bl);
    }
    const metricRows = blocks
      .filter((b) => b.isMain)
      .map((b) => {
        const m = nightMetrics(b);
        return { day: b.day, tags: nightTags.get(b.id) ?? [], values: { totalSleepS: m.totalSleepS, latencyS: m.latencyS, efficiency: m.efficiency, hrv: b.vitals.hrv_rmssd ?? null } };
      });
    const comparisons = [];
    for (const t of SLEEP_TAGS) for (const metric of ['totalSleepS', 'latencyS', 'efficiency', 'hrv']) {
      const c = compareTag(metricRows, t.id, metric, input.toDay);
      if (c) comparisons.push(c);
    }
    return {
      nights: all
        .filter((b) => inRange(b.day))
        .map((b) => {
          const s = sessions.find((x) => x.value.id === b.id)!;
          return {
            id: b.id,
            version: String(s.root.version),
            day: b.day,
            isMain: b.isMain,
            shown: shownIds.has(b.id),
            sourceId: b.sourceId,
            manual: b.manual,
            startAt: b.startAt,
            endAt: b.endAt,
            metrics: nightMetrics(b),
            vitals: s.value.vitals,
            tags: nightTags.get(b.id) ?? [],
            checkin: checkins.find((c) => c.day === b.day) ?? null,
          };
        }),
      days: totals.filter((t) => inRange(t.day)).map((t) => ({ day: t.day, totalSleepS: t.totalSleepS, upTo: t.upTo, naps: t.naps })),
      averages: { week: averageSleep(totals, input.toDay, SLEEP.averageWindows[0]), month: averageSleep(totals, input.toDay, SLEEP.averageWindows[1]) },
      needS,
      debt: needS != null ? sleepDebt(totals, input.toDay, needS) : null,
      regularity: regularity(blocks.filter((b) => b.day <= input.toDay)),
      sleepRegularityIndex: mainSources.length ? sleepRegularityIndex(blocks, mainSources[0]!, input.toDay) : null,
      socialJetLag: settings?.workDays.length ? socialJetLag(blocks, settings.workDays, input.toDay) : null,
      baselines,
      comparisons,
    };
  },
});

export const SLEEP_COMMANDS = [logSleep, updateSleep, deleteSleep, logSleepCheckin, deleteSleepCheckin, listSleep];
