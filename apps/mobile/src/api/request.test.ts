// The API call's 401 (api/request.ts): a 401 is about the session the call was made with, which may
// have ended while the call was out (a sign-out, another account signing in).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { ACCOUNT_DELETED } from '@swole/shared';
import { ApiError, createApi, type CallSession } from './request';

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b2';

/** An app whose calls the test answers: `signIn` switches the session, `answer` settles the call that is out. */
function app(first: string) {
  let user: string | null = first;
  const marked: string[] = [];
  const signedOut: string[] = [];
  let answer: (res: Response) => void = () => assert.fail('no call is out');
  let sent: () => void = () => {};
  const api = createApi({
    baseUrl: 'https://api.test',
    session: async (): Promise<CallSession> => (user ? { token: `token of ${user}`, userId: user } : 'signed-out'),
    signedInUser: () => user,
    forgetAccount: (id) => void marked.push(id),
    signOut: async () => {
      if (user) signedOut.push(user);
      user = null;
    },
    fetch: (_url, init) =>
      new Promise((resolve) => {
        assert.equal((init.headers as Record<string, string>).Authorization, `Bearer token of ${user}`);
        answer = resolve;
        sent();
      }),
  });
  return {
    api,
    marked,
    signedOut,
    signIn: (id: string | null) => void (user = id),
    answer: (res: Response) => answer(res),
    /** Resolves once a call has gone out. */
    out: () => new Promise<void>((r) => (sent = r)),
  };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('a 401 account_deleted marks the account whose token made the call and signs it out', async () => {
  const a = app(A);
  const out = a.out();
  const call = a.api('/v1/me', z.unknown());
  await out;
  a.answer(json(401, { error: 'unauthorized', code: ACCOUNT_DELETED, message: 'gone' }));
  await assert.rejects(call, (e: unknown) => e instanceof ApiError && e.status === 401 && e.code === ACCOUNT_DELETED);
  assert.deepEqual(a.marked, [A]);
  assert.deepEqual(a.signedOut, [A]);
});

test('a late 401 account_deleted for an account signed out since, with another signed in: that account is marked, the one signed in now is neither marked nor signed out', async () => {
  const a = app(A);
  const out = a.out();
  const call = a.api('/v1/me', z.unknown());
  await out;
  a.signIn(B); // A signs out and B signs in while A's call is out
  a.answer(json(401, { error: 'unauthorized', code: ACCOUNT_DELETED, message: 'gone' }));
  await assert.rejects(call, (e: unknown) => e instanceof ApiError && e.code === ACCOUNT_DELETED);
  assert.deepEqual(a.marked, [A], "A's data goes; B's unsynced data stays");
  assert.deepEqual(a.signedOut, [], 'B keeps its sign-in');
});

test('a late 401 for an expired session of an account signed out since does not sign out the one signed in now', async () => {
  const a = app(A);
  const out = a.out();
  const call = a.api('/v1/me', z.unknown());
  await out;
  a.signIn(B);
  a.answer(json(401, { error: 'unauthorized', message: 'expired' }));
  await assert.rejects(call, (e: unknown) => e instanceof ApiError && e.status === 401 && e.code === undefined);
  assert.deepEqual(a.marked, []);
  assert.deepEqual(a.signedOut, []);
});
