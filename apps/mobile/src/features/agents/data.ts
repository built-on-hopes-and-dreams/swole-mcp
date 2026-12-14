import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { agentsResponseSchema, type AgentScope, type ConnectedAgent } from '@swole/shared';
import { api, command, json } from '../../api/client';
import { useUserScope } from '../../user/UserScope';

/**
 * Connected agents (ADR 0026): who may read or change the user's training through MCP. The list
 * lives on the server (Supabase's grants joined with our permissions), cached per user like /me
 * so the screen draws at once (ADR 0003) and refreshes on open.
 */
export const agentsQueryKey = ['agents'] as const;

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
    onMutate: (scopes) => o.apply((list) => list.map((a) => (a.clientId === clientId ? { ...a, scopes } : a))),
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

/** 204 answers have no body (the client reads it as null). */
const agentsVoid = z.null();
