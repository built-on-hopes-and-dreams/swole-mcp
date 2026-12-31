/// <reference types="node" />
// A request that did not reach the server is over at once and can be sent again: it does not wait for the lists that are read again after
// it, which are as far out of reach.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { server } from '../../../test/stubs/api-client';
import { useAnswerRequest, useRequests, useSendRequest } from './data';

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

test('an answered request leaves the list at once, however long the lists take', async (t) => {
  const [id, other] = ['00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2'];
  const card = { id: '00000000-0000-4000-8000-0000000000b1', username: 'nina', displayName: 'Nina', avatarUrl: null, relationship: 'incoming', requestId: id, isPrivate: false, bio: '' };
  let hangs = false;
  server.answer = (method) => {
    if (method === 'POST') return { result: 'declined' };
    return hangs ? new Promise(() => {}) : { incoming: [{ id, from: card, at: '2026-12-31T06:00:00Z' }, { id: other, from: { ...card, id: other }, at: '2026-12-31T06:00:00Z' }], sent: [] };
  };
  let answer!: ReturnType<typeof useAnswerRequest>;
  let ids: string[] = [];
  const Page = () => ((answer = useAnswerRequest()), (ids = useRequests().data?.incoming.map((x) => x.id) ?? []), null);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } } });
  const settle = () => act(async () => void (await new Promise((f) => setTimeout(f, 10))));
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<QueryClientProvider client={client}><Page /></QueryClientProvider>)));
  t.after(() => act(async () => (r.unmount(), client.clear())));
  await settle();
  assert.deepEqual(ids, [id, other]);
  hangs = true;
  await act(async () => answer.mutate({ id, accept: false, userId: card.id }));
  await settle();
  assert.deepEqual([answer.isPending, ids], [false, [other]]);
});
