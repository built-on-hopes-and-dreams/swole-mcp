import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { SyncEntity } from '@swole/shared';
import {
  NO_AGENT_EDIT,
  NO_SHOWN_EDIT,
  TAG_MS,
  shownExpire,
  shownOnEdit,
  shownRelease,
  shownReplay,
  type AgentEdit,
  type AgentEdits,
  type AgentEditView,
} from './agentEdits';

/** What an agent is doing to one document right now (agentEdits.ts). */
export function useAgentEditState(edits: AgentEdits, entity: SyncEntity, id: string | null | undefined): AgentEditView {
  const subscribe = useCallback((fn: () => void) => (id ? edits.subscribe(entity, id, fn) : () => {}), [edits, entity, id]);
  return useSyncExternalStore(subscribe, () => (id ? edits.get(entity, id) : NO_AGENT_EDIT));
}

/**
 * What one screen shows of it: who is editing, and the change to light up for TAG_MS. `hold`
 * (unsaved changes on screen) keeps a change back; `replay` shows it ("Load it").
 */
export function useAgentEditView(
  edits: AgentEdits,
  entity: SyncEntity,
  id: string | null | undefined,
  hold = false,
): { editing: string | null; shown: AgentEdit | null; held: AgentEdit | null; latestBy: string | null; replay: () => void } {
  const now = useAgentEditState(edits, entity, id);
  const [s, setS] = useState(NO_SHOWN_EDIT);
  useEffect(() => setS((x) => shownOnEdit(x, now.edit, hold)), [now.edit]); // eslint-disable-line react-hooks/exhaustive-deps
  // The changes on screen ended without Load it (saved, or kept as theirs): the held change goes.
  useEffect(() => {
    if (!hold) setS(shownRelease);
  }, [hold]);
  const key = s.shown?.key;
  useEffect(() => {
    if (key === undefined) return;
    const t = setTimeout(() => setS((x) => shownExpire(x, key)), TAG_MS);
    return () => clearTimeout(t);
  }, [key]);
  return { editing: now.editing, shown: s.shown, held: s.held, latestBy: now.latestBy, replay: useCallback(() => setS(shownReplay), []) };
}
