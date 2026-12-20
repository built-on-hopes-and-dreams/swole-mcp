/**
 * The multi-add tray at the foot of Log food (lifestyle 2.10: "Multi-add tray at the bottom ('Add
 * 3')"): foods picked from search, recents, a scan or Describe wait here with their portion, and one
 * tap logs them all as one change (one Undo). RN-free; the screens draw it.
 */
import { createStore } from 'zustand/vanilla';
import type { CommandInput, EntryOrigin } from '@swole/shared';
import type { Engine, GroupCommand } from '../../data/engine';

type LogItem = CommandInput<'log_food'>['items'][number];

export interface TrayItem {
  key: string;
  foodId: string;
  name: string;
  /** What log_food is sent: an amount of the food's basis unit, or a portion and how many. */
  amount: number | null;
  portionId: string | null;
  quantity: number | null;
  /** How the portion reads ("2 × Roti", "150 g"). */
  text: string;
  /** Energy and protein of this amount; null: the food lists no value. */
  energyJ: number | null;
  proteinG: number | null;
  origin: EntryOrigin;
}

let seq = 0;

export function createTray() {
  const store = createStore<{ items: TrayItem[] }>(() => ({ items: [] }));
  return Object.assign(store, {
    add: (item: Omit<TrayItem, 'key'>) => store.setState(({ items }) => ({ items: [...items, { ...item, key: `t${++seq}` }] })),
    remove: (key: string) => store.setState(({ items }) => ({ items: items.filter((i) => i.key !== key) })),
    clear: () => store.setState({ items: [] }),
  });
}

export const tray = createTray();

const logItem = (i: TrayItem): LogItem => (i.portionId ? { foodId: i.foodId, portionId: i.portionId, quantity: i.quantity ?? 1 } : { foodId: i.foodId, amount: i.amount! });

/**
 * The commands that log the tray at `at` in a meal slot: one log_food per way the items were found
 * (an entry keeps how it was logged), run together as one change.
 */
export function trayCommands(items: readonly TrayItem[], at: string, mealSlotId: string): GroupCommand[] {
  const byOrigin = new Map<EntryOrigin, LogItem[]>();
  for (const i of items) (byOrigin.get(i.origin) ?? byOrigin.set(i.origin, []).get(i.origin)!).push(logItem(i));
  return [...byOrigin].map(([origin, list]) => ({ name: 'log_food', input: { items: list, at, mealSlotId, origin } }));
}

/** Logs the tray and empties it; Undo (the caller's snackbar) takes every entry back. */
export async function logTray(engine: Engine, items: readonly TrayItem[], at: string, mealSlotId: string) {
  return engine.runAll(trayCommands(items, at, mealSlotId), { groupId: engine.uuid() });
}
