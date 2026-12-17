import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { agentsResponseSchema, changesCursor, type AgentScope, type ChangeSummary, type ConnectedAgent } from '@swole/shared';
import { api, command, json } from '../../api/client';
import { useUserScope } from '../../user/UserScope';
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
    // A cache restored from an older app is not re-checked by the fetcher.
    select: (data) => (agentsResponseSchema.safeParse(data).success ? data.agents : undefined),
    refetchOnMount: 'always',
  });

type Agents = { agents: ConnectedAgent[] };

/** Edits the cached list at once; the server's answer (or a failure) settles it. */
function useOptimisticAgents() {
  const qc = useQueryClient();
  return {
    async apply(edit: (agents: ConnectedAgent[]) => ConnectedAgent[]) {
      await qc.cancelQueries({ queryKey: agentsQueryKey });
      const previous = qc.getQueryData<Agents>(agentsQueryKey);
      if (previous) qc.setQueryData<Agents>(agentsQueryKey, { agents: edit(previous.agents) });
      return { previous };
    },
    restore(ctx: { previous?: Agents } | undefined) {
      if (ctx?.previous) qc.setQueryData(agentsQueryKey, ctx.previous);
    },
    settle: () => qc.invalidateQueries({ queryKey: agentsQueryKey }),
  };
}

/** What one agent may do. Applies on its next call. Writes run in order per agent. */
export function useSetAgentScopes(clientId: string) {
  const o = useOptimisticAgents();
  return useMutation({
    mutationKey: ['agents', 'scopes', clientId],
    scope: { id: `agent-${clientId}` },
    mutationFn: (scopes: AgentScope[]) => api(`/v1/agents/${encodeURIComponent(clientId)}`, agentsVoid, json('PATCH', { scopes })),
    onMutate: (scopes) => o.apply((list) => list.map((a) => (a.clientId === clientId ? { ...a, scopes, permissionsSet: true } : a))),
    onError: (_e, _v, ctx) => o.restore(ctx),
    onSettled: o.settle,
  });
}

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
 * Puts back what one change did, on the server. The key is the change's own, so a second tap or a
 * retry after a lost answer replays the first undo instead of failing. The phone then pulls straight away so the undone
 * documents show here too (they came from the server, not this phone's outbox).
 */
export function useUndoChange() {
  const qc = useQueryClient();
  const { sync } = useUserScope();
  return useMutation({
    mutationKey: ['agents', 'undo'],
    mutationFn: (changeId: string) => command('undo_change', { changeId, idempotencyKey: `undo-${changeId}` }),
    onSuccess: () => sync.refresh(),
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
