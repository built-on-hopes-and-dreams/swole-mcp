import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { SyncEntity } from '@swole/shared';
import {
  NO_AGENT_EDIT,
  NO_SHOWN_EDIT,
  TAG_MS,
  shownExpire,
  shownOnEdit,
  shownRelease,
  shownReplay,
  type AgentAdding,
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
 * (unsaved changes on screen) keeps a change back; `replay` shows it ("Load it"). When the hold
 * ends by itself, the change kept back is dropped (`afterHold` 'drop': the user kept their own) or
 * shown ('show': the screen was waiting to draw the new version).
 */
export function useAgentEditView(
  edits: AgentEdits,
  entity: SyncEntity,
  id: string | null | undefined,
  hold = false,
  afterHold: 'drop' | 'show' = 'drop',
): { editing: string | null; shown: AgentEdit | null; held: AgentEdit | null; latestBy: string | null; replay: () => void } {
  const now = useAgentEditState(edits, entity, id);
  const [s, setS] = useState(NO_SHOWN_EDIT);
  useEffect(() => setS((x) => shownOnEdit(x, now.edit, hold)), [now.edit]); // eslint-disable-line react-hooks/exhaustive-deps
  // The hold ended: changes on screen saved or kept as theirs ('drop'), or the new version drawn ('show').
  useEffect(() => {
    if (!hold) setS(afterHold === 'show' ? shownReplay : shownRelease);
  }, [hold]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = s.shown?.key;
  useEffect(() => {
    if (key === undefined) return;
    const t = setTimeout(() => setS((x) => shownExpire(x, key)), TAG_MS);
    return () => clearTimeout(t);
  }, [key]);
  return { editing: now.editing, shown: s.shown, held: s.held, latestBy: now.latestBy, replay: useCallback(() => setS(shownReplay), []) };
}

/** The documents of one kind an agent is creating now, for a list to show where they will appear. */
export function useAgentAdding(edits: AgentEdits, entity: SyncEntity): readonly AgentAdding[] {
  const subscribe = useCallback((fn: () => void) => edits.subscribeAdding(entity, fn), [edits, entity]);
  return useSyncExternalStore(subscribe, () => edits.adding(entity));
}

/**
 * Whether the latest change was stored after the server read on screen came back (`drawnAt`), for a
 * view drawn from the server: the change waits until a newer read is drawn. `drawnAt` undefined:
 * the view is drawn from the phone's own copy, nothing to wait for.
 */
export const arrivedAfterRead = (edit: AgentEdit | null, drawnAt: number | undefined): boolean => drawnAt !== undefined && edit !== null && edit.at > drawnAt;

/**
 * useAgentEditView for a view drawn from a server read (`drawnAt`: when the read on screen came
 * back, 0 while one runs). A change stored after that read waits until a newer read is drawn, even
 * once the store has let it go; if that takes longer than its tag would have stayed, it is dropped,
 * so it never lights old content late.
 */
export function useServerDrawnEditView(edits: AgentEdits, entity: SyncEntity, id: string | null | undefined, drawnAt: number) {
  const current = useAgentEditState(edits, entity, id).edit;
  const held = useRef<AgentEdit | null>(null);
  const wait = arrivedAfterRead(current, drawnAt) || arrivedAfterRead(held.current, drawnAt);
  const fresh = held.current !== null && Date.now() - held.current.at < TAG_MS;
  const view = useAgentEditView(edits, entity, id, wait, fresh ? 'show' : 'drop');
  held.current = view.held;
  return view;
}
