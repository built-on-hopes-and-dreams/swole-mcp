/**
 * Moving, copying and deleting what is logged (lifestyle D-1 "copy a whole meal or day to another day;
 * edit any past day", 2.10 "long-press to edit, move, copy, delete"). Every one is a shared command,
 * and every destructive or bulk one offers Undo in the snackbar (principle 10). RN-free.
 */
import { foodOwner, type CommandInput } from '@swole/shared';
import type { Engine, GroupCommand } from '../../data/engine';
import { undoable, undoableAll } from './actions';
import type { DayEntry } from './DayParts';

type LogItem = CommandInput<'log_food'>['items'][number];

/** The same local time on another day, at the entry's own offset. */
export const atOn = (at: string, day: string) => `${day}${at.slice(10)}`;

/** What log_food needs to log this entry again: the food with its portion (matched by label) or amount, or the quick add's values. */
export function itemOf(engine: Engine, e: DayEntry): LogItem {
  if (!e.foodId) return { quick: { label: e.name, values: e.values as Record<string, number> }, note: e.note || undefined } as LogItem;
  if (e.portion) {
    const food = engine.aggregate('food', { id: e.foodId }, { owner: foodOwner(engine.owner, e.foodId) });
    const p = food?.value.portions.find((x) => x.label === e.portion!.label && x.basisAmount === e.portion!.basisAmount);
    if (p) return { foodId: e.foodId, portionId: p.id, quantity: e.quantity };
    return { foodId: e.foodId, amount: e.quantity * e.portion.basisAmount };
  }
  return { foodId: e.foodId, amount: e.quantity };
}

export const deleteEntries = (engine: Engine, entries: readonly DayEntry[], what: string) =>
  undoableAll(
    engine,
    entries.map((e) => ({ name: 'delete_food_entry', input: { entryId: e.id } })),
    `Deleted ${what}`,
  );

/** Moves an entry to another meal, and to another day when `day` differs (same local time). */
export function moveEntry(engine: Engine, e: DayEntry, to: { day: string; mealSlotId: string }, what: string) {
  const sameDay = e.at.slice(0, 10) === to.day;
  return undoable(engine, 'update_food_entry', { entryId: e.id, mealSlotId: to.mealSlotId, ...(sameDay ? {} : { at: atOn(e.at, to.day) }) }, `Moved ${e.name} to ${what}`);
}

/** Copies entries to a day and meal, each at its own local time on that day. */
export function copyEntries(engine: Engine, entries: readonly DayEntry[], to: { day: string; mealSlotId: string }, what: string) {
  const cmds: GroupCommand[] = entries.map((e) => ({ name: 'log_food', input: { items: [itemOf(engine, e)], at: atOn(e.at, to.day), mealSlotId: to.mealSlotId, origin: 'copy' } }));
  return undoableAll(engine, cmds, `Copied ${entries.length === 1 ? entries[0]!.name : `${entries.length} foods`} to ${what}`);
}

export const copyMeal = (engine: Engine, fromDay: string, mealSlotId: string, toDay: string, toMealSlotId: string, what: string) =>
  undoable(engine, 'copy_meal', { fromDay, mealSlotId, toDay, toMealSlotId }, `Copied the meal to ${what}`);

export const copyDay = (engine: Engine, fromDay: string, toDay: string, what: string) => undoable(engine, 'copy_day', { fromDay, toDay }, `Copied the day to ${what}`);

/** A saved meal made from logged entries (each with its portion or amount); quick adds can't be saved. */
export function saveMealFrom(engine: Engine, name: string, entries: readonly DayEntry[]) {
  const items = entries.flatMap((e) => {
    if (!e.foodId) return [];
    const i = itemOf(engine, e) as { foodId: string; amount?: number; portionId?: string; quantity?: number };
    return [{ foodId: i.foodId, amount: i.amount, portionId: i.portionId, quantity: i.quantity }];
  });
  return undoable(engine, 'create_saved_meal', { name, items }, `Saved ${name}`);
}
