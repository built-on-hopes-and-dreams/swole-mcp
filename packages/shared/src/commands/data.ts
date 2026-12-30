/**
 * Reads several commands share: workouts by filter, the latest weigh-in, a template's or a routine's
 * live state, and the rules every writer of a workout follows (its times, its sets' done times).
 */
import { z } from 'zod';
import { dateKeyAt } from '../calendar.ts';
import { isoAtOffset, offsetOf, type ProfileData } from '../db/aggregates.ts';
import type { MeasurementKindId } from '../body.ts';
import type { PrivacySettings } from '../social.ts';
import type { BaseTx } from '../db/tx.ts';
import type { Order, Where } from '../db/sql.ts';
import { doneOccurrences, resolveRoutine, type Routine, type ScheduledRef } from '../routines.ts';
import { WORKOUT_MAX_HOURS, WORKOUT_MAX_MS, type Workout } from '../workout.ts';
import { CommandError } from './define.ts';

export interface WorkoutQuery {
  /** Started strictly before this time. */
  before?: string;
  /** Started at or after this time. */
  after?: string;
  /** Only workouts with this exercise. */
  exerciseId?: string;
  /** Only workouts with one of these. */
  exerciseIds?: readonly string[];
  /** Only workouts started for this routine. */
  routineId?: string;
  /** Only finished ones (a running workout is never shown as finished). */
  finishedOnly?: boolean;
  /** Newest first; undefined = all. */
  limit?: number;
}

export interface Loaded<T> {
  value: T;
  version: string;
}

/** Workouts newest first (start, then id), whole, with their versions. */
export async function workoutsWhere(tx: BaseTx, q: WorkoutQuery): Promise<Loaded<Workout>[]> {
  const where: Record<string, Where[string]> = {};
  if (q.before || q.after) where.started_at = { ...(q.before ? { lt: q.before } : {}), ...(q.after ? { gte: q.after } : {}) };
  if (q.routineId) where.routine_id = q.routineId;
  if (q.finishedOnly) where.ended_at = { ne: null };
  const exercises = q.exerciseId ? [q.exerciseId] : q.exerciseIds;
  if (exercises) {
    const inst = await tx.select('workout_exercises', { exercise_id: { in: exercises } });
    const ids = [...new Set(inst.map((i) => i.workout_id))];
    if (!ids.length) return [];
    where.id = { in: ids };
  }
  const list = await tx.aggregateList('workout', where, [
    ['started_at', 'desc'],
    ['id', 'desc'],
  ], { limit: q.limit });
  return list.map((x) => ({ value: x.value, version: String(x.root.version) }));
}

/** One workout with its version, or null. */
export async function workoutById(tx: BaseTx, id: string): Promise<Loaded<Workout> | null> {
  const e = await tx.aggregateEntry('workout', { id });
  return e ? { value: e.value, version: String(e.root.version) } : null;
}

/** The latest measurement of a kind (one side, one pose) at or before a time (or ever), or null. */
export async function latestMeasurement(tx: BaseTx, kind: MeasurementKindId, at?: string): Promise<{ id: string; value: number } | null> {
  const q = latestQuery(kind, at);
  const [m] = await tx.select('body_measurements', q.where, q.order, 1);
  return m ? { id: m.id, value: m.value } : null;
}

/** The latest weigh-in at or before a time (or ever), or null. */
export async function latestWeighIn(tx: BaseTx, at?: string): Promise<{ id: string; massKg: number } | null> {
  const w = await latestMeasurement(tx, 'weight', at);
  return w && { id: w.id, massKg: w.value };
}

/**
 * Which reading of a kind counts: the latest at or before `at` (a workout's start: its own body weight,
 * finish_workout), or the latest of all (left out: the profile's height and weight, the fallback for
 * workouts with none). One rule for the commands and the phone's screens, which read the same rows.
 */
export const latestQuery = (kind: MeasurementKindId, at?: string) => ({
  where: { kind_id: kind, ...(at ? { at: { lte: at } } : {}) } satisfies Where,
  order: [
    ['at', 'desc'],
    ['id', 'desc'],
  ] as const satisfies Order,
});

/** An ISO time at a workout's own offset, so every time of one workout reads alike. */
export const atWorkoutOffset = (iso: string, startedAt: string) => isoAtOffset(iso, offsetOf(startedAt));

/**
 * A finished workout's times (owner's answers O5/O6): it ends after it starts, at most 24 hours
 * later, and not in the future. The database checks the same (workouts__ended_at__max_length, generated from WORKOUT_MAX_MS).
 */
export function checkWorkoutTimes(startedAt: string, endedAt: string, now: string, path: (string | number)[] = []) {
  const s = Date.parse(startedAt);
  const e = Date.parse(endedAt);
  if (e <= s) throw new CommandError('invalid', 'It ends before it starts', { path: [...path, 'endedAt'] });
  if (e - s > WORKOUT_MAX_MS) throw new CommandError('invalid', `A workout lasts at most ${WORKOUT_MAX_HOURS} hours`, { path: [...path, 'endedAt'] });
  if (e > Date.parse(now)) throw new CommandError('invalid', `It ends in the future (now is ${now})`, { path: [...path, 'endedAt'] });
}

/** Where a set's done time may lie: from the start to the end, or to start + WORKOUT_MAX_MS while it runs (O5). */
export function doneWindow(w: Pick<Workout, 'startedAt' | 'endedAt'>): [number, number] {
  const s = Date.parse(w.startedAt);
  return [s, w.endedAt ? Date.parse(w.endedAt) : s + WORKOUT_MAX_MS];
}

export function checkDoneAt(w: Pick<Workout, 'startedAt' | 'endedAt'>, doneAt: string, path: (string | number)[]) {
  const [from, to] = doneWindow(w);
  const t = Date.parse(doneAt);
  if (t < from || t > to)
    throw new CommandError('invalid', `doneAt must be within the workout (${w.startedAt} to ${w.endedAt ?? `its start + ${WORKOUT_MAX_HOURS} hours`})`, { path });
}

/** A routine's live state, or not_found (an archived routine is deleted). */
export async function liveRoutine(tx: BaseTx, id: string, path: (string | number)[]): Promise<Loaded<Routine>> {
  const e = await tx.aggregateEntry('routine', { id });
  if (!e || e.root.archived_at != null) throw new CommandError('not_found', `No routine with id ${id}`, { entity: 'routine', id, path });
  return { value: e.value, version: String(e.root.version) };
}

/** Which of the routine's planned workouts finished workouts did. */
export async function routineDone(tx: BaseTx, r: Routine, exceptWorkout: string | null = null) {
  const ws = (await workoutsWhere(tx, { routineId: r.id, finishedOnly: true })).filter((w) => w.value.id !== exceptWorkout);
  return doneOccurrences(
    r,
    ws.map((w) => ({ startedAt: w.value.startedAt, endedAt: w.value.endedAt, scheduled: w.value.scheduled })),
  );
}

/** A routine workout a workout says it did must be one the routine plans (a notice when it was already done). */
export async function checkScheduled(tx: BaseTx, ref: ScheduledRef | null, selfId: string | null) {
  if (ref == null) return;
  const r = (await liveRoutine(tx, ref.routineId, ['scheduled', 'routineId'])).value;
  const done = await routineDone(tx, r, selfId);
  const plan = resolveRoutine(r, done, dateKeyAt(Date.parse(tx.now), r.timeZone));
  const o = plan.occurrences.find((x) => x.occurrence === ref.occurrence) ?? plan.missed.find((x) => x.occurrence === ref.occurrence);
  if (!o) throw new CommandError('invalid', `Routine "${r.name}" has no planned workout ${ref.occurrence}. Use get_routine for its occurrences.`, { path: ['scheduled', 'occurrence'] });
  if (done.has(ref.occurrence)) tx.notice({ code: 'already_done', message: `Workout ${ref.occurrence} of "${r.name}" was already done on ${done.get(ref.occurrence)}.`, path: ['scheduled'] });
}

export const isoTime = z.iso.datetime({ offset: true });

/**
 * When a dated thing happened, at the UTC offset where it happened (lifestyle 2.3): its day and clock
 * time are local to that offset. Required on every dated write: Swole keeps no time zone, and the
 * server's clock (an agent's command time) reads UTC, so there is no "now" to stand in for it.
 */
export const happenedAt = (what: string) =>
  isoTime.describe(`${what}: ISO 8601 with the UTC offset where the user was, e.g. 2026-12-19T13:05:00+05:30 (that offset decides its day and meal slot). Required.`);

/** The UTC offset where the user is, for a dated write that names a day rather than a time (2.3). */
export const utcOffsetMinSchema = z
  .number()
  .int()
  .min(-840)
  .max(840)
  .describe('The UTC offset where the user is, in minutes (India 330, London 0 or 60, New York -300 or -240). Required: Swole keeps no time zone.');

/** Your profile as commands and GET /me read it: the profile rows, your latest weight and height, your privacy settings. */
export async function profileView(tx: BaseTx): Promise<{ profile: ProfileData; bodyMassKg: number | null; statureM: number | null; privacy: PrivacySettings; bio: string }> {
  const [profile, privacy, weight, height] = await Promise.all([tx.aggregate('profile', {}), tx.aggregate('privacy', {}), latestMeasurement(tx, 'weight'), latestMeasurement(tx, 'height')]);
  if (!profile || !privacy) throw new CommandError('not_found', 'This account has no profile');
  const { bio, ...settings } = privacy;
  return { profile, bodyMassKg: weight?.value ?? null, statureM: height?.value ?? null, privacy: settings, bio };
}
