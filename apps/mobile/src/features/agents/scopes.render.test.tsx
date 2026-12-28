/// <reference types="node" />
// What an agent may do, picked quickly: every tap counts, whatever the server is still saving, refusing or answering in between.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create } from 'react-test-renderer';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { AgentScope } from '@swole/shared';
import { agentsQueryKey } from './keys';
import { useAgentScopes } from './edits';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const turn = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));

/** The hook over a server that saves one thing at a time, when the test lets it (`answer`). */
async function agent(t: TestContext) {
  const s = { stored: ['read'] as readonly AgentScope[], waiting: [] as ((ok: boolean) => void)[], down: false };
  const list = async () => {
    if (s.down) throw new Error('down');
    return { scopes: s.stored };
  };
  const server = {
    read: async () => (await list()).scopes,
    save: async (scopes: readonly AgentScope[]) => {
      if (!(await new Promise<boolean>((done) => s.waiting.push(done)))) throw new Error('refused');
      s.stored = scopes;
    },
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  let may!: ReturnType<typeof useAgentScopes>;
  const Probe = () => {
    const q = useQuery({ queryKey: agentsQueryKey, queryFn: list });
    may = useAgentScopes('c1', q.data?.scopes ?? [], server);
    return null;
  };
  let r!: ReturnType<typeof create>;
  await act(async () => void (r = create(<QueryClientProvider client={qc}><Probe /></QueryClientProvider>)));
  t.after(() => act(async () => (r.unmount(), qc.clear())));
  await turn();
  return {
    s,
    may: () => may,
    tick: (scope: AgentScope) => act(async () => may.set(scope, !may.scopes.includes(scope))),
    answer: async (ok = true) => {
      s.waiting.shift()!(ok);
      await turn();
    },
    readAgain: async () => {
      await act(async () => void (await qc.invalidateQueries({ queryKey: agentsQueryKey })));
      await turn();
    },
  };
}

test('ticked one after another on a slow connection, all are saved and none unticks meanwhile', async (t) => {
  const a = await agent(t);
  await a.tick('write:templates');
  await a.tick('write:exercises');
  await turn();
  await a.answer();
  await a.readAgain();
  assert.deepEqual(a.may().scopes, ['read', 'write:templates', 'write:exercises']);
  await a.tick('write:body');
  await a.answer();
  await a.answer();
  assert.deepEqual(a.s.stored, ['read', 'read:health', 'write:templates', 'write:exercises', 'write:body']);
  assert.deepEqual(a.may().scopes, a.s.stored);
  assert.equal(a.may().saving, false);
});

test('one that fails takes back only itself, and says so until the next tap', async (t) => {
  const a = await agent(t);
  await a.tick('write:templates');
  await a.tick('write:exercises');
  await turn();
  await a.answer(false);
  assert.deepEqual(a.may().scopes, ['read', 'write:exercises']);
  await a.answer();
  assert.deepEqual(a.s.stored, ['read', 'write:exercises']);
  assert.match(a.may().error!.message, /refused/);
  await a.tick('write:exercises');
  assert.equal(a.may().error, null);
  await turn();
  await a.answer();
  assert.deepEqual(a.s.stored, ['read']);
});

test('with the server down nothing is shown that isn’t so', async (t) => {
  const a = await agent(t);
  a.s.down = true;
  await a.tick('write:templates');
  await a.tick('write:exercises');
  await turn();
  await turn();
  assert.deepEqual(a.may().scopes, ['read']);
  assert.match(a.may().error!.message, /down/);
});
