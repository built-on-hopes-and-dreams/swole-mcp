/**
 * Picking what an agent may do. A tap is one step ("this one on"), saved in order. What shows is the server's list with
 * the steps still being saved laid over it (https://tanstack.com/query/v5/docs/framework/react/guides/optimistic-updates#via-the-ui),
 * so an answer that comes between two never unticks one, and a step that fails takes back only itself. The server
 * takes the whole choice at once: each save starts from what it holds then.
 * The calls themselves come from data.ts, so this runs in Node's render tests.
 */
import { useState } from 'react';
import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';
import { toggledScopes, type AgentScope } from '@swole/shared';
import { agentsQueryKey } from './keys';

interface Step {
  scope: AgentScope;
  on: boolean;
}

/** The choice after a step: a scope that needs another brings it along (write:body with read:health), as on the consent page. */
const stepped = (scopes: readonly AgentScope[], s: Step): readonly AgentScope[] => (scopes.includes(s.scope) === s.on ? scopes : toggledScopes(scopes, s.scope));

export function useAgentScopes(clientId: string, stored: readonly AgentScope[], server: { read: () => Promise<readonly AgentScope[]>; save: (scopes: readonly AgentScope[]) => Promise<unknown> }) {
  const qc = useQueryClient();
  const [error, setError] = useState<Error | null>(null);
  const mutationKey = ['agents', 'scopes', clientId];
  const { mutate } = useMutation({
    mutationKey,
    meta: { said: true },
    scope: { id: `agent-${clientId}` },
    mutationFn: async (s: Step) => server.save(stepped(await server.read(), s)),
    onError: setError,
    // Still being saved until the list shows it.
    onSettled: () => qc.invalidateQueries({ queryKey: agentsQueryKey }),
  });
  const saving = useMutationState({ filters: { mutationKey, status: 'pending' }, select: (m) => m.state.variables as Step });
  const scopes = saving.reduce(stepped, stored);
  return {
    scopes,
    /** Something is being saved, so it has permissions on record from now on. */
    saving: saving.length > 0,
    /** Why the last step that failed did, until the next tap. */
    error,
    set(scope: AgentScope, on: boolean) {
      setError(null);
      mutate({ scope, on });
    },
  };
}
