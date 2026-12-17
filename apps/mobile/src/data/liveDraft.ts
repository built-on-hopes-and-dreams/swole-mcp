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

const same = (a: string, b: string) => a === b || Date.parse(a) === Date.parse(b);

/**
 * @param base the stored version the draft was copied from; null for a record not saved yet (or
 *   a draft whose base is unknown), which nothing elsewhere can change.
 * @param kept a newer stored version the user chose to keep their draft over: it stays quiet until
 *   the record changes again.
 */
export function liveDraftState(input: { base: string | null | undefined; kept: string | null; stored: StoredVersion | null; dirty: boolean }): LiveDraftState {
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
