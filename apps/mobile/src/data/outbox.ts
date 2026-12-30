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

/**
 * Gives a kept change today's name and shape, writing only one that differs (a phone may be nearly full), and
 * resolves the further changes it splits into, each with an id of its own.
 */
function rewrite(sql: SqlDb, table: '_pending' | '_changes' | '_rejected', m: { change_id: string; command: string; input: string }, iso: string): { changeId: string; command: string; input: string }[] {
  const [first, ...more] = upgradeCommand({ command: m.command, input: JSON.parse(m.input) as Input }, givenAt(iso));
  const input = JSON.stringify(first.input);
  if (m.command !== first.command || m.input !== input) sql.runSync(`UPDATE ${table} SET command = ?, input = ? WHERE change_id = ?`, first.command, input, m.change_id);
  return more.map((c, i) => ({ changeId: derivedUuid(m.change_id, 'upgraded', String(i)), command: c.command, input: JSON.stringify(c.input) }));
}

/** Rewrites the outbox and the refused changes the user can still send again. Runs inside the caller's transaction. */
export function upgradeOutbox(sql: SqlDb, nextMutationId: () => number): void {
  // An answered one is renamed too: a refusal is shown, and tried again, by its name. Only what is still to be sent is split.
  const queued = sql.getAllSync<{ answered: number; change_id: string; command: string; input: string; issued_at: string; base_seq: number }>(
    'SELECT result IS NOT NULL AS answered, change_id, command, input, issued_at, base_seq FROM _pending ORDER BY id',
  );
  for (const m of queued) {
    const more = rewrite(sql, '_pending', m, m.issued_at);
    if (m.answered) continue;
    for (const c of more)
      sql.runSync(
        'INSERT INTO _pending (id, change_id, command, input, issued_at, group_id, coalesce_key, base_seq) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)',
        nextMutationId(),
        c.changeId,
        c.command,
        c.input,
        m.issued_at,
        m.base_seq,
      );
  }
  // What an undo reads of a change, by the same name.
  for (const m of sql.getAllSync<{ change_id: string; command: string; input: string; issued_at: string }>('SELECT change_id, command, input, issued_at FROM _changes')) rewrite(sql, '_changes', m, m.issued_at);
  for (const r of sql.getAllSync<{ change_id: string; command: string; input: string; at: string; error: string }>('SELECT change_id, command, input, at, error FROM _rejected'))
    for (const c of rewrite(sql, '_rejected', r, r.at)) sql.runSync('INSERT INTO _rejected (change_id, command, input, error, at) VALUES (?, ?, ?, ?, ?)', c.changeId, c.command, c.input, r.error, r.at);
}
