/// <reference types="node" />
// A request that did not reach the server is over at once and can be sent again: it does not wait for the lists that are read again after
// it, which are as far out of reach.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { server } from '../../../test/stubs/api-client';
import { useRequests, useSendRequest } from './data';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('a request that failed can be sent again while the lists are still being read', async (t) => {
  const asked: string[] = [];
  let hangs = false;
  server.answer = (method) => {
    asked.push(method);
    if (method === 'POST') throw new Error('out of reach');
    return hangs ? new Promise(() => {}) : { incoming: [], sent: [] };
  };
  let send!: ReturnType<typeof useSendRequest>;
  const Page = () => ((send = useSendRequest()), useRequests(), null);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } } });
  const settle = () => act(async () => void (await new Promise((f) => setTimeout(f, 10))));
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<QueryClientProvider client={client}><Page /></QueryClientProvider>)));
  t.after(() => act(async () => (r.unmount(), client.clear())));
  await settle();
  hangs = true;
  await act(async () => send.mutate({ username: 'priya', userId: 'u' }));
  await settle();
  assert.deepEqual([send.isPending, send.isError, asked.at(-1)], [false, true, 'GET'], 'over, and the lists are read again');
});
