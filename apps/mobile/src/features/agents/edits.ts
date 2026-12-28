/**
 * Edits to the list of connected agents, shown at once and settled by the server (data.ts gives the calls themselves, so
 * these run in Node's render tests).
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toggledScopes, type AgentScope, type ConnectedAgent } from '@swole/shared';
import { agentsQueryKey } from './keys';

type Agents = { agents: ConnectedAgent[] };

/** Edits the cached list at once; the server's answer (or a failure) settles it. */
export function useOptimisticAgents() {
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
    /** The list is read again once the last change is through: an answer from between two would untick what the next one is still saving. */
    settle: () => (qc.isMutating({ mutationKey: ['agents'] }) > 1 ? undefined : qc.invalidateQueries({ queryKey: agentsQueryKey })),
  };
}

/** What one agent may do. Applies on its next call. Writes run in order per agent. `toggle` starts from what was picked last, drawn yet or not. */
export function useAgentScopes(clientId: string, send: (scopes: AgentScope[]) => Promise<unknown>) {
  const o = useOptimisticAgents();
  const qc = useQueryClient();
  const save = useMutation({
    mutationKey: ['agents', 'scopes', clientId],
    meta: { said: true },
    scope: { id: `agent-${clientId}` },
    mutationFn: send,
    onMutate: (scopes) => o.apply((list) => list.map((a) => (a.clientId === clientId ? { ...a, scopes, permissionsSet: true } : a))),
    onError: (_e, _v, ctx) => o.restore(ctx),
    onSettled: o.settle,
  });
  const toggle = (s: AgentScope) => {
    const now = qc.getQueryData<Agents>(agentsQueryKey)?.agents.find((a) => a.clientId === clientId);
    // A scope that needs another brings it along (write:body with read:health), as on the consent page.
    if (now) save.mutate(toggledScopes(now.scopes, s));
  };
  return { ...save, toggle };
}
