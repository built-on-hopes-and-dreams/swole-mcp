/// <reference types="node" />
// What an agent may do, picked quickly: every tap counts, also while the server is still saving the ones before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create } from 'react-test-renderer';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { AgentScope } from '@swole/shared';
import { agentsQueryKey } from './keys';
import { useAgentScopes } from './edits';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('permissions ticked one after another are all saved, however slow the server is', async (t) => {
  const ID = 'c1';
  let stored: AgentScope[] = ['read'];
  const agents = () => ({ agents: [{ clientId: ID, name: 'Claude', uri: null, logoUri: null, scopes: stored, permissionsSet: true, connectedAt: '2026-12-28T03:36:00.000Z', lastUsedAt: null, recentChanges: [] }] });
  const saves: (() => void)[] = [];
  const send = async (scopes: AgentScope[]) => {
    await new Promise<void>((done) => saves.push(done));
    stored = scopes;
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  let set!: ReturnType<typeof useAgentScopes>;
  const Probe = () => {
    useQuery({ queryKey: agentsQueryKey, queryFn: async () => agents() });
    set = useAgentScopes(ID, send);
    return null;
  };
  let r!: ReturnType<typeof create>;
  await act(async () => void (r = create(<QueryClientProvider client={qc}><Probe /></QueryClientProvider>)));
  t.after(() => act(async () => { r.unmount(); qc.clear(); }));
  const turn = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));

  await turn();
  await act(async () => set.toggle('write:templates'));
  await act(async () => set.toggle('write:exercises'));
  await turn();
  saves.shift()!(); // the first is saved; the second still waits
  await turn();
  assert.equal(qc.isMutating({ mutationKey: ['agents'] }), 1);
  await act(async () => set.toggle('write:body'));
  while (qc.isMutating({ mutationKey: ['agents'] })) {
    saves.shift()?.();
    await turn();
  }
  assert.deepEqual(stored, ['read', 'read:health', 'write:templates', 'write:exercises', 'write:body']);
});
