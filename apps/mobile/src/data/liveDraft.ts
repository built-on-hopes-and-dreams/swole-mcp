/**
 * Live editors (ADR 0030, build spec §6.5). An editor works on a draft of a saved root, with its base:
 * the root's `version` (a change number) when it was loaded. When the root changes elsewhere while the
 * editor is open (an agent over MCP, another phone):
 * - a draft with no changes takes the new version by itself;
 * - a draft with changes says so and lets the user load the new version or keep theirs;
 * - a root deleted elsewhere says so, and lets the user throw the draft away or keep editing.
 * "Elsewhere" is the engine's record of the last version another writer made (`foreignVersion`), so
 * the echo of the editor's own save never reads as someone else's change. RN-free and pure.
 */

export interface StoredRoot {
  /** The stored root's `version`, as text. */
  version: string;
  /** Archived (a definition's delete). */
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

const newer = (a: string, b: string) => Number(a) > Number(b);

/**
 * @param base the version the draft was loaded at; null for a root not saved yet, which nothing elsewhere can change.
 * @param kept a version the user chose to keep their draft over: it stays quiet until the root changes again ('' for a root gone).
 * @param foreign the last version another writer made (null: none since this phone has had it).
 */
export function liveDraftState(input: { base: string | null; kept: string | null; stored: StoredRoot | null; foreign: string | null; dirty: boolean }): LiveDraftState {
  const { base, kept, stored, foreign, dirty } = input;
  if (base == null) return { kind: 'current' };
  if (stored == null) return kept === '' ? { kind: 'current' } : { kind: 'deleted', version: null };
  if (foreign == null || !newer(foreign, base) || (kept != null && kept !== '' && !newer(foreign, kept))) return { kind: 'current' };
  if (stored.deleted) return { kind: 'deleted', version: foreign };
  return dirty ? { kind: 'changed', version: foreign } : { kind: 'reload' };
}

/** What "keep mine" records for a state: the version to stay quiet about ('' for a root gone from the phone). */
export const keptFor = (s: LiveDraftState): string | null => (s.kind === 'changed' ? s.version : s.kind === 'deleted' ? (s.version ?? '') : null);
