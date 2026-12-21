/**
 * Stacks that log themselves (D-11 "logged each day with one tap, or automatically if the user
 * chooses"): the phone logs each such stack once a day, the first time the Lifestyle tab shows that
 * day. log_stack makes the same entry ids on every phone and the server (one row per item and day),
 * so two phones never log it twice; a phone-only marker remembers that this phone already logged it
 * that day, so entries the user deleted stay deleted. A stack with a time logs once that time has come,
 * at that time (so it lands in its meal and the hour it is taken); one without, when the phone gets to
 * it. The background task runs the same, so it logs while the app stays closed.
 */
import { CommandError, compareInstants, localIsoTime } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { healthDataAllowed } from '../lifestyle/consent';
import { atTime } from '../lifestyle/time';

const MARK = 'auto-stack';

/** Logs today's automatic stacks not logged on this phone yet. Returns how many it logged. */
export async function autoLogStacks(engine: Engine, day: string): Promise<number> {
  const now = engine.now();
  const at = localIsoTime(now);
  if (at.slice(0, 10) !== day) return 0;
  // Without the health-data consent nothing is recorded (log_stack would refuse); try again once it is given.
  if (!healthDataAllowed(engine)) return 0;
  let n = 0;
  for (const { value: s } of engine.aggregates('daily_stack', { archived_at: null, auto_log: true })) {
    const key = `${s.id}:${day}`;
    if (engine.drafts.get<boolean>(MARK, key)) continue;
    const when = s.localTime ? atTime(day, s.localTime, now) : at;
    if (compareInstants(when, at) > 0) continue; // not its time yet: a later run logs it
    engine.drafts.put(MARK, key, true);
    try {
      await engine.run('log_stack', { stackId: s.id, at: when });
      n++;
    } catch (e) {
      // A stack whose items went (a deleted food) shows on the stacks screen; it is not tried again today.
      if (!(e instanceof CommandError)) throw e;
    }
  }
  return n;
}

/** Runs autoLogStacks for the day shown when it is today, and again when the stacks change (an agent's new stack). */
export function followAutoStacks(engine: Engine, day: string): () => void {
  const run = () => void autoLogStacks(engine, day);
  run();
  return engine.subscribe(['daily_stacks'], run);
}
