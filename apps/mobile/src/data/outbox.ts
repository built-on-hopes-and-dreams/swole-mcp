/**
 * Unsent commands written by an earlier app version, in the words this one sends (ADR 0073). The phone keeps
 * what it couldn't send across an update, and the server knows only today's commands, so a command that
 * was renamed or changed its input is rewritten once, when the new version replaces the mirror. An entry
 * goes when no phone can still hold a queue that needs it.
 */
import { derivedUuid, localIsoTime } from '@swole/shared';
import type { SqlDb } from './sqlite';

type Input = Record<string, unknown>;
export interface QueuedCommand {
  command: string;
  input: Input;
}

/** Puts `v` under `to` when the input has `from`. */
const renamed = (i: Input, from: string, to: string): Input => {
  if (!(from in i)) return i;
  const { [from]: v, ...rest } = i;
  return { ...rest, [to]: v };
};
const reading = (r: unknown) => renamed(renamed(r as Input, 'siteId', 'kind'), 'lengthM', 'value');
const height = (value: unknown, at: string): QueuedCommand => ({ command: 'log_measurements', input: { readings: [{ kind: 'height', value }], at, note: '' } });

/**
 * A queued command as this version sends it: usually one, two where it did two things (a profile save that
 * held a height, which is a measurement now). `at` is when it was given.
 */
export function upgradeCommand({ command, input }: QueuedCommand, at: string): [QueuedCommand, ...QueuedCommand[]] {
  switch (command) {
    case 'log_measurements':
      return [{ command, input: { ...input, readings: (input.readings as unknown[]).map(reading) } }];
    case 'update_measurement':
      return [{ command, input: renamed(input, 'lengthM', 'value') }];
    case 'update_weigh_in':
      return [{ command: 'update_measurement', input: renamed(renamed(input, 'weighInId', 'readingId'), 'massKg', 'value') }];
    case 'delete_weigh_in':
      return [{ command: 'delete_measurement', input: renamed(input, 'weighInId', 'readingId') }];
    case 'update_lifestyle_settings': {
      if (!('trackedSites' in input)) return [{ command, input }];
      const next = renamed(input, 'trackedSites', 'trackedMeasurements');
      return [{ command, input: { ...next, trackedMeasurements: (next.trackedMeasurements as unknown[]).map(reading) } }];
    }
    case 'update_profile': {
      const { statureM, ...rest } = input;
      const units = rest.units as { system: string; custom?: Input } | undefined;
      if (units?.custom) {
        const { stature: _, ...custom } = units.custom;
        rest.units = { ...units, custom };
      }
      if (statureM == null) return [{ command, input: rest }];
      return Object.keys(rest).length ? [{ command, input: rest }, height(statureM, at)] : [height(statureM, at)];
    }
    case 'complete_onboarding': {
      if ('measurements' in input) return [{ command, input }];
      const { statureM, weighIn, ...rest } = input as { statureM?: number; weighIn?: { massKg: number; at: string } };
      const measurements = [...(weighIn ? [{ kind: 'weight', value: weighIn.massKg }] : []), ...(statureM != null ? [{ kind: 'height', value: statureM }] : [])];
      return [{ command, input: { ...rest, measurements, at: weighIn?.at ?? at } }];
    }
    default:
      return [{ command, input }];
  }
}

/** When a command was given, on this phone's clock and so on its local day. */
const givenAt = (iso: string) => localIsoTime(new Date(iso));

/** Most need nothing, and an update writes no more than it must: a phone may be nearly full. */
const changed = (was: { command: string; input: string }, now: QueuedCommand) => was.command !== now.command || was.input !== JSON.stringify(now.input);

/** Rewrites the outbox and the refused changes the user can still send again. Runs inside the caller's transaction. */
export function upgradeOutbox(sql: SqlDb, nextMutationId: () => number): void {
  // An answered one is renamed too: a refusal is shown, and tried again, by its name. Only what is still to be sent is split.
  const queued = sql.getAllSync<{ answered: number; id: number; change_id: string; command: string; input: string; issued_at: string; base_seq: number }>(
    'SELECT result IS NOT NULL AS answered, id, change_id, command, input, issued_at, base_seq FROM _pending ORDER BY id',
  );
  for (const m of queued) {
    const [first, ...more] = upgradeCommand({ command: m.command, input: JSON.parse(m.input) as Input }, givenAt(m.issued_at));
    if (changed(m, first)) sql.runSync('UPDATE _pending SET command = ?, input = ? WHERE id = ?', first.command, JSON.stringify(first.input), m.id);
    if (m.answered) continue;
    for (const [i, c] of more.entries())
      sql.runSync(
        'INSERT INTO _pending (id, change_id, command, input, issued_at, group_id, coalesce_key, base_seq) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)',
        nextMutationId(),
        derivedUuid(m.change_id, 'upgraded', String(i)),
        c.command,
        JSON.stringify(c.input),
        m.issued_at,
        m.base_seq,
      );
  }
  // What an undo reads of a change, by the same name.
  for (const m of sql.getAllSync<{ change_id: string; command: string; input: string; issued_at: string }>('SELECT change_id, command, input, issued_at FROM _changes')) {
    const [first] = upgradeCommand({ command: m.command, input: JSON.parse(m.input) as Input }, givenAt(m.issued_at));
    if (changed(m, first)) sql.runSync('UPDATE _changes SET command = ?, input = ? WHERE change_id = ?', first.command, JSON.stringify(first.input), m.change_id);
  }
  const refused = sql.getAllSync<{ change_id: string; command: string; input: string; at: string; error: string }>('SELECT change_id, command, input, at, error FROM _rejected');
  for (const r of refused) {
    const [first, ...more] = upgradeCommand({ command: r.command, input: JSON.parse(r.input) as Input }, givenAt(r.at));
    if (changed(r, first)) sql.runSync('UPDATE _rejected SET command = ?, input = ? WHERE change_id = ?', first.command, JSON.stringify(first.input), r.change_id);
    for (const [i, c] of more.entries())
      sql.runSync('INSERT INTO _rejected (change_id, command, input, error, at) VALUES (?, ?, ?, ?, ?)', derivedUuid(r.change_id, 'upgraded', String(i)), c.command, JSON.stringify(c.input), r.error, r.at);
  }
}
