import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { agentsResponseSchema, changesCursor, type ChangeSummary } from '@swole/shared';
import { api, command, json } from '../../api/client';
import { useUserScope } from '../../user/UserScope';
import { useAgentScopes, useOptimisticAgents } from './edits';
import { agentsQueryKey } from './keys';
import { mayHaveOlder } from './present';

/**
 * Connected agents (ADR 0026): who may read or change the user's training through MCP. The list
 * lives on the server (Supabase's grants joined with our permissions), cached per user like /me
 * so the screen draws at once (ADR 0003) and refreshes on open.
 */
export { agentsQueryKey };

export const useAgents = () =>
  useQuery({
    queryKey: agentsQueryKey,
    queryFn: () => api('/v1/agents', agentsResponseSchema),
    select: (data) => data.agents,
    refetchOnMount: 'always',
  });

/** What one agent may do (edits.ts). */
export const useSetAgentScopes = (clientId: string) =>
  useAgentScopes(clientId, (scopes) => api(`/v1/agents/${encodeURIComponent(clientId)}`, agentsVoid, json('PATCH', { scopes })));

/** Ends its sessions at Supabase and removes its permissions. */
export function useDisconnectAgent(clientId: string) {
  const o = useOptimisticAgents();
  return useMutation({
    mutationKey: ['agents', 'disconnect', clientId],
    scope: { id: `agent-${clientId}` },
    mutationFn: () => api(`/v1/agents/${encodeURIComponent(clientId)}`, agentsVoid, { method: 'DELETE' }),
    onMutate: () => o.apply((list) => list.filter((a) => a.clientId !== clientId)),
    onError: (_e, _v, ctx) => o.restore(ctx),
    onSettled: o.settle,
  });
}

/**
 * Puts back what one of an agent's changes did: the generic undo_change, queued like every change the
 * app makes (the phone's own log doesn't hold an agent's change, so the server works it out). The
 * undone rows arrive with the pull, and the agents list reads again then (serverViews).
 */
export function useUndoChange() {
  const qc = useQueryClient();
  const { engine } = useUserScope();
  return useMutation({
    mutationKey: ['agents', 'undo'],
    meta: { said: true },
    mutationFn: (changeId: string) => engine.queue('undo_change', { changeId }),
    onSettled: () => qc.invalidateQueries({ queryKey: agentsQueryKey }),
  });
}

/**
 * An agent's changes older than the ones the list brought (`recent`), a page at a time, from the
 * same list_changes command agents use. Nothing loads until the first loadMore().
 */
export function useOlderChanges(clientId: string, recent: readonly ChangeSummary[]) {
  const last = recent.at(-1);
  const start = last ? changesCursor(last) : null;
  const [asked, setAsked] = useState(false);
  const q = useInfiniteQuery({
    queryKey: ['agents', 'older', clientId, start],
    queryFn: ({ pageParam }) => command('list_changes', { limit: 20, clientId, cursor: pageParam }),
    initialPageParam: start ?? undefined,
    getNextPageParam: (page) => page.next ?? undefined,
    enabled: asked && start != null,
  });
  return {
    changes: q.data?.pages.flatMap((p) => p.changes) ?? [],
    mayHaveMore: mayHaveOlder(recent.length, q.data ? q.hasNextPage : null),
    loading: q.isFetching,
    error: q.error,
    loadMore: () => (asked ? q.fetchNextPage() : setAsked(true)),
  };
}

/** 204 answers have no body (the client reads it as null). */
const agentsVoid = z.null();
