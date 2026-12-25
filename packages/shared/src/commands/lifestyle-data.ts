/**
 * Reads the diet, body and sleep commands share (lifestyle 2.11 "command context"): foods of the
 * catalogue or your own by id, an entry's nutrients from its frozen revision, meal slots, data
 * sources, the day's kind from the routine's plan, and the facts the calculator and guardrail need.
 * Ranges read by the indexed `day` columns, never whole tables.
 */
import { dateKeyAt } from '../calendar.ts';
import { CATALOGUE_ACCOUNT } from '../db/registry.ts';
import { timeCol, type Food, type FoodEntry, type FoodRevision, revisionOf, type MealSlot } from '../db/lifestyle-aggregates.ts';
import type { BaseTx } from '../db/tx.ts';
import type { Rec } from '../db/sql.ts';
import { freshKeys } from '../db/positions.ts';
import { derivedUuid } from '../db/ids.ts';
import { localDay } from '../diet/day.ts';
import { entryAmount, scaled, type Nutrients } from '../diet/totals.ts';
import type { CalcBasis } from '../body/navy.ts';
import { ageOnDay } from '../profile.ts';
import { TARGETS } from '../lifestyle-constants.ts';
import { resolveRoutine } from '../routines.ts';
import { CommandError } from './define.ts';
import { latestMeasurement, routineDone } from './data.ts';
import { offsetOf } from '../db/time.ts';

export const foodOwner = (owner: string, foodId: string) => (foodId.startsWith('f-') ? CATALOGUE_ACCOUNT : owner);

/** A food (catalogue or your own) with its stored root row, or null. */
export async function foodEntry(tx: BaseTx, foodId: string): Promise<{ value: Food; root: Rec; catalogue: boolean } | null> {
  const catalogue = foodId.startsWith('f-');
  const e = await tx.aggregateEntry('food', { id: foodId }, { owner: foodOwner(tx.owner, foodId) });
  return e ? { ...e, catalogue } : null;
}

/** A food you may log or use as an ingredient: live (not archived), else not_found. */
export async function liveFood(tx: BaseTx, foodId: string, path: (string | number)[]): Promise<{ value: Food; root: Rec; catalogue: boolean }> {
  const f = await foodEntry(tx, foodId);
  if (!f || f.root.archived_at != null) throw new CommandError('not_found', `No food with id ${foodId}. Use find_foods to get ids.`, { entity: 'food', id: foodId, path });
  return f;
}

/** One revision of a food (any owner it may belong to). */
export async function foodRevision(tx: BaseTx, foodId: string, revision: number): Promise<FoodRevision | null> {
  const owner = foodOwner(tx.owner, foodId);
  const [r] = await tx.select('food_revisions', { owner_id: owner, food_id: foodId, revision }, [], 1);
  if (!r) return null;
  const ings = await tx.select('recipe_ingredients', { owner_id: owner, food_id: foodId, revision });
  return revisionOf(r as Rec, ings as Rec[]);
}

/** Revisions entries point at, read once per food and revision. */
export async function revisionsFor(tx: BaseTx, refs: readonly { id: string; revision: number }[]): Promise<Map<string, FoodRevision>> {
  const out = new Map<string, FoodRevision>();
  for (const r of refs) {
    const k = `${r.id}#${r.revision}`;
    if (out.has(k)) continue;
    const rev = await foodRevision(tx, r.id, r.revision);
    if (rev) out.set(k, rev);
  }
  return out;
}

/** What an entry ate: its revision's values for its amount, or a quick add's own values (basis 1 unit). */
export function entryNutrients(e: FoodEntry, revs: ReadonlyMap<string, FoodRevision>): Nutrients {
  if (!e.food) return scaled(e.quick ?? {}, { basisAmount: 1, basisUnit: 'unit' }, e.quantity);
  const rev = revs.get(`${e.food.id}#${e.food.revision}`);
  if (!rev) return {};
  return scaled(rev.values, rev, entryAmount({ quantity: e.quantity, portionBasisAmount: e.portion?.basisAmount ?? null }));
}

export const entryName = (e: FoodEntry, revs: ReadonlyMap<string, FoodRevision>) => (e.food ? (revs.get(`${e.food.id}#${e.food.revision}`)?.name ?? e.food.id) : (e.quickLabel ?? 'Quick add'));

// ── meal slots ────────────────────────────────────────────────────────────────

/**
 * The slots a new account starts with, made the first time a meal is logged. Ids are derived from
 * the owner and name, so two phones logging offline make the same rows. Usual times are starting
 * values the user moves (D-12); they place agent entries that name no slot.
 */
export const DEFAULT_MEAL_SLOTS = [
  { name: 'Breakfast', usualTime: '08:00' },
  { name: 'Lunch', usualTime: '13:00' },
  { name: 'Snacks', usualTime: '17:00' },
  { name: 'Dinner', usualTime: '20:30' },
] as const;

/** The default slots of an account, with the ids every phone and the server derive for them. */
export function defaultMealSlots(owner: string): MealSlot[] {
  const positions = freshKeys(DEFAULT_MEAL_SLOTS.length);
  return DEFAULT_MEAL_SLOTS.map((d, i) => ({ id: derivedUuid(owner, 'meal_slot', d.name), name: d.name, usualTime: d.usualTime, position: positions[i]!, reminderTime: null }));
}

/** The slots a day shows: the live ones, else (none ever made) the defaults the first entry makes. Reads only. */
export async function shownMealSlots(tx: BaseTx): Promise<MealSlot[]> {
  const live = await tx.aggregateList('meal_slot', { archived_at: null }, [['position', 'asc'], ['id', 'asc']]);
  if (live.length) return live.map((x) => x.value);
  return (await tx.select('meal_slots', {}, [], 1)).length ? [] : defaultMealSlots(tx.owner);
}

/** The live meal slots in their order, made from the defaults when there are none yet. */
export async function mealSlots(tx: BaseTx): Promise<MealSlot[]> {
  const live = await tx.aggregateList('meal_slot', { archived_at: null }, [['position', 'asc'], ['id', 'asc']]);
  if (live.length) return live.map((x) => x.value);
  const any = await tx.select('meal_slots', {}, [], 1);
  if (any.length) return [];
  const made: MealSlot[] = [];
  for (const slot of defaultMealSlots(tx.owner)) {
    if (await tx.insertIfAbsent('meal_slots', { id: slot.id, name: slot.name, usual_time: timeCol(slot.usualTime), position: slot.position, reminder_time: null, archived_at: null })) made.push(slot);
  }
  return made;
}

/** The slot an entry goes in: the one named, else the one whose usual time is nearest the entry's local time. */
export async function slotFor(tx: BaseTx, at: string, mealSlotId: string | undefined, path: (string | number)[]): Promise<string> {
  const slots = await mealSlots(tx);
  if (mealSlotId) {
    if (!slots.some((s) => s.id === mealSlotId)) throw new CommandError('not_found', `No meal slot with id ${mealSlotId}. get_day lists them.`, { entity: 'meal_slot', id: mealSlotId, path });
    return mealSlotId;
  }
  if (!slots.length) throw new CommandError('invalid', 'You have no meal slots: add one in the app first', { path });
  return nearestSlot(slots, at)!.id;
}

/** The slot whose usual time is nearest a time's local clock time (across midnight); slots without a time come last. */
export function nearestSlot<S extends { usualTime: string | null }>(slots: readonly S[], at: string): S | null {
  const local = new Date(Date.parse(at) + offsetOf(at) * 60_000);
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
  const dist = (t: string | null) => {
    if (!t) return 1e9;
    const m = Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const d = Math.abs(m - minute);
    return Math.min(d, 1440 - d);
  };
  return [...slots].sort((a, b) => dist(a.usualTime) - dist(b.usualTime))[0] ?? null;
}

// ── sources, profile facts ────────────────────────────────────────────────────

/** The account's "entered by hand" data source (agents' entries name it too, ADR 0047). */
export async function manualSourceId(tx: BaseTx): Promise<string> {
  const [s] = await tx.select('data_sources', { kind: 'manual' }, [], 1);
  if (!s) throw new CommandError('internal', 'Your account has no manual data source');
  return s.id;
}

/** The calculation basis (2.6): the profile's sex, or the basis chosen for `unspecified`. */
export async function calcBasis(tx: BaseTx): Promise<CalcBasis | null> {
  const [p, s] = await Promise.all([tx.aggregate('profile', {}), tx.aggregate('lifestyle_settings', {})]);
  if (p?.sex === 'female' || p?.sex === 'male') return p.sex;
  return s?.calcBasis ?? null;
}

export interface BodyFacts {
  basis: CalcBasis;
  massKg: number;
  heightM: number;
  ageYears: number;
}

/** What the calculator and the guardrail need on a local day (age is on that day), or `invalid` naming what is missing. */
export async function bodyFacts(tx: BaseTx, day: string, path: (string | number)[] = []): Promise<BodyFacts> {
  const [p, basis, w, h] = await Promise.all([tx.aggregate('profile', {}), calcBasis(tx), latestMeasurement(tx, 'weight'), latestMeasurement(tx, 'height')]);
  const missing = [!basis && 'calculation basis (lifestyle settings)', !w && 'a weigh-in', !h && 'height', !p?.birthDate && 'birth date'].filter(Boolean);
  if (missing.length) throw new CommandError('invalid', `Targets need ${missing.join(', ')} first`, { path, reason: 'facts_missing', missing });
  return { basis: basis!, massKg: w!.value, heightM: h!.value, ageYears: ageOnDay(p!.birthDate!, day) };
}

/** Under 18 on a day (one rule, `app.is_minor_on`): no birth date counts as a minor. */
export async function isMinorOn(tx: BaseTx, day: string): Promise<boolean> {
  const p = await tx.aggregate('profile', {});
  if (!p?.birthDate) return true;
  return ageOnDay(p.birthDate, day) < TARGETS.adultAge;
}

/** Does an active routine plan a workout on this day (its own zone)? Decides a new day's kind (D-6). */
export async function routinePlansWorkout(tx: BaseTx, day: string): Promise<boolean> {
  const routines = await tx.aggregateList('routine', { archived_at: null });
  for (const { value: r } of routines) {
    if (r.endedAt) continue;
    const done = await routineDone(tx, r);
    const plan = resolveRoutine(r, done, dateKeyAt(Date.parse(tx.now), r.timeZone));
    if (plan.occurrences.some((o) => o.date === day && o.status !== 'dropped') || plan.missed.some((m) => m.date === day)) return true;
  }
  return false;
}

/** The civil date of an instant at its own offset. */
export const dayOf = (iso: string) => localDay(iso, offsetOf(iso));
