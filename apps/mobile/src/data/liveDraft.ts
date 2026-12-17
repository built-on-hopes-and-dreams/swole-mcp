/**
 * Live editors (ADR 0030). An editor works on a copy (a draft) of a saved record. When the saved
 * record changes elsewhere while the editor is open (an agent over MCP, another phone):
 * - a draft with no changes takes the new version by itself;
 * - a draft with changes says so and lets the user load the new version or keep theirs;
 * - a record deleted elsewhere says so, and lets the user throw the draft away or keep editing
 *   (saving brings it back).
 * Any editor of any synced record uses this: it gives the version it copied, the stored one, and
 * whether the draft holds changes. RN-free and pure, so tests drive it.
 */

export interface StoredVersion {
  /** The stored row's `updated_at`. */
  version: string;
  deleted: boolean;
}

export type LiveDraftState =
  /** Nothing to do. */
  | { kind: 'current' }
  /** Take the stored version now: the draft holds no changes. */
  | { kind: 'reload' }
  /** Changed elsewhere while the draft holds changes: ask. */
  | { kind: 'changed'; version: string }
  /** Deleted elsewhere: ask. */
  | { kind: 'deleted'; version: string | null };

/**
 * One stored version as [epoch milliseconds, the digits below a millisecond], however it is written:
 * the phone's own ISO stamp (`…:05.123Z`) or the server's (`… 05.123456+00:00`). The parts are read
 * by hand, so no engine's Date.parse ever has to read six fraction digits. Throws on anything else.
 */
function versionKey(v: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)$/.exec(v);
  if (!m) throw new Error(`[sync] not a stored version: ${v}`);
  const frac = (m[3] ?? '').padEnd(6, '0');
  const zone = m[4] === 'Z' ? 'Z' : m[4]!.length === 3 ? `${m[4]}:00` : `${m[4]!.slice(0, 3)}:${m[4]!.slice(-2)}`;
  const ms = Date.parse(`${m[1]}T${m[2]}.${frac.slice(0, 3)}${zone}`);
  return `${ms}.${frac.slice(3)}`;
}

/** Whether two stored versions are the same instant (ADR 0030); null is "none". */
export const sameVersion = (a: string | null, b: string | null): boolean => a === b || (a !== null && b !== null && versionKey(a) === versionKey(b));
const same = (a: string, b: string) => sameVersion(a, b);

/**
 * @param base the stored version the draft was copied from; null for a record not saved yet, which
 *   nothing elsewhere can change.
 * @param kept a newer stored version the user chose to keep their draft over: it stays quiet until
 *   the record changes again.
 */
export function liveDraftState(input: { base: string | null; kept: string | null; stored: StoredVersion | null; dirty: boolean }): LiveDraftState {
  const { base, kept, stored, dirty } = input;
  if (base == null) return { kind: 'current' };
  if (stored == null) return kept === '' ? { kind: 'current' } : { kind: 'deleted', version: null };
  if (same(stored.version, base) || (kept != null && kept !== '' && same(stored.version, kept))) return { kind: 'current' };
  if (stored.deleted) return { kind: 'deleted', version: stored.version };
  return dirty ? { kind: 'changed', version: stored.version } : { kind: 'reload' };
}

/** What "keep mine" records for a state: the version to stay quiet about ('' for a record gone from the phone). */
export const keptFor = (s: LiveDraftState): string | null =>
  s.kind === 'changed' ? s.version : s.kind === 'deleted' ? (s.version ?? '') : null;
