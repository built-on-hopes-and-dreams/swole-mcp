/**
 * Diet actions that change what is logged. Every destructive or bulk one says what it did in the
 * Undo snackbar (lifestyle principle 10, 2.10); Undo writes the previous version back as a new change
 * through the same `undo_change` agents use, whether or not the first change has been pushed yet.
 */
import { CommandError, type CommandInput, type CommandName, type CommandOutput } from '@swole/shared';
import type { Engine, GroupCommand } from '../../data/engine';
import { notices } from '../../ui/notice/notices';
import { snackbar } from '../../ui/snackbar/snackbar';
import { atOnDay } from './days';
import { waterText, type DietUnits } from './format';

/** Runs one command and offers to undo it. Returns its output, or null when nothing changed. */
export async function undoable<N extends CommandName>(engine: Engine, name: N, input: CommandInput<N>, message: string): Promise<unknown> {
  const r = await guarded(() => engine.run(name, input));
  if (r?.changeId) snackbar.show({ message, undo: () => undoChange(engine, r.changeId!) });
  return r?.output ?? null;
}

/** Runs several commands as one change (one SQLite transaction, one group) and offers to undo them all. */
export async function undoableAll(engine: Engine, commands: readonly GroupCommand[], message: string): Promise<void> {
  if (!commands.length) return;
  const rs = await guarded(() => engine.runAll(commands, { groupId: engine.uuid() }));
  const first = rs?.find((r) => r.changeId);
  if (first?.changeId) snackbar.show({ message, undo: () => undoChange(engine, first.changeId!) });
}

/**
 * The snackbar's Undo: puts a change back through undo_change. When the rows changed since (an
 * agent's edit, another phone's), undo_change refuses and the notice says why, as for any refusal.
 */
export const undoChange = (engine: Engine, changeId: string) => guarded(() => engine.undo(changeId));

/** A command the phone refuses says why, as a notice; anything else is a fault and throws. */
export async function guarded<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof CommandError)) throw e;
    notices.show({ key: `diet:${e.code}`, group: 'diet', title: "That didn't save", body: e.message });
    return null;
  }
}

/** Runs a command that needs no Undo (a log the user sees land), reporting a refusal the same way. */
export const quiet = <N extends CommandName>(engine: Engine, name: N, input: CommandInput<N>) => guarded(() => engine.run(name, input));

/**
 * Logs a daily stack by hand (D-11's one tap), with Undo (a stack is several entries: a bulk action,
 * principle 10). It is logged when the tap happens on today, also before the stack's own time; on
 * another day, at the stack's own time (else the time now) on that day.
 */
export const logStack = (engine: Engine, s: { id: string; name: string; localTime: string | null }, day: string) =>
  undoable(engine, 'log_stack', { stackId: s.id, at: atOnDay(day, engine.now(), s.localTime) }, `Logged ${s.name}`);

/** Takes back the water drunk last on a day (get_day lists it in the order it was drunk), naming how much, with Undo. */
export function takeBackWater(engine: Engine, water: readonly { id: string; volumeM3: number }[], units: DietUnits) {
  const last = water[water.length - 1];
  return last ? undoable(engine, 'delete_water_entry', { entryId: last.id }, `Took back ${waterText(last.volumeM3, units)} of water`) : Promise.resolve(null);
}

/**
 * Saves a plan; editing a proposal also deletes the proposal, in the same change (one group): both or
 * neither, so a refusal never leaves two plans. Returns the saved plan, or null when refused.
 */
export async function savePlan(engine: Engine, input: CommandInput<'set_nutrition_plan'>, replaces: string | null) {
  const rs = await guarded(() => engine.runAll([{ name: 'set_nutrition_plan', input }, ...(replaces ? [{ name: 'delete_nutrition_plan' as const, input: { planId: replaces } }] : [])], { groupId: engine.uuid() }));
  return rs ? (rs[0]!.output as CommandOutput<'set_nutrition_plan'>).plan : null;
}
