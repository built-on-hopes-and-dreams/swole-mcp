import { useEffect, useState } from 'react';
import type { SyncEntity } from '@swole/shared';
import { useLocal, type LocalDb } from './db';
import { keptFor, liveDraftState, type LiveDraftState } from './liveDraft';
import { ownRowVersion, ownTableOf } from './pull';

/**
 * An editor's draft of a synced record, kept live (ADR 0030, liveDraft.ts). Re-renders when the
 * stored record changes; reloads a draft with no changes by itself (`reload` is called); otherwise
 * returns the state for the screen to show, with `keep` for "keep mine".
 */
export function useLiveDraft(
  db: LocalDb,
  opts: { entity: SyncEntity; id: string | null | undefined; base: string | null | undefined; dirty: boolean; reload: () => void },
): { state: LiveDraftState; keep: () => void } {
  const { entity, id, base, dirty, reload } = opts;
  const stored = useLocal(db, [ownTableOf(entity)], () => (id ? ownRowVersion(db, entity, id) : null), [entity, id]);
  const [kept, setKept] = useState<{ base: string | null | undefined; version: string | null }>({ base, version: null });
  // A new base (reloaded, saved, another record) forgets what was kept over the old one.
  const keptVersion = kept.base === base ? kept.version : null;
  const state = liveDraftState({ base, kept: keptVersion, stored, dirty });
  const reloadNow = state.kind === 'reload';
  useEffect(() => {
    if (reloadNow) reload();
  }, [reloadNow, stored?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  return { state, keep: () => setKept({ base, version: keptFor(state) }) };
}
