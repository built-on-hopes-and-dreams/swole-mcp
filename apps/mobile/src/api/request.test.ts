// The API call's 401 (api/request.ts): a 401 is about the session the call was made with, which may
// have ended while the call was out (a sign-out, another account signing in).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { ACCOUNT_DELETED, PROTOCOL_HEADER, SERVER_BEHIND, SIGN_IN_UNCHECKED, SYNC_PROTOCOL, UPGRADE_REQUIRED } from '@swole/shared';
import { ApiError, createApi, type CallSession } from './request';

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b2';

/** An app whose calls the test answers: `signIn` switches the session, `answer` settles the call that is out. */
function app(first: string) {
  let user: string | null = first;
  const marked: string[] = [];
  const signedOut: string[] = [];
  let outdated = 0;
  let answer: (res: Response) => void = () => assert.fail('no call is out');
  let sent: () => void = () => {};
  const api = createApi({
    baseUrl: 'https://api.test',
    session: async (): Promise<CallSession> => (user ? { token: `token of ${user}`, userId: user } : 'signed-out'),
    renew: async () => assert.fail('no new token is asked for'),
    signedInUser: () => user,
    forgetAccount: (id) => void marked.push(id),
    outdated: () => void outdated++,
    signOut: async () => {
      if (user) signedOut.push(user);
      user = null;
    },
    fetch: (_url, init) =>
      new Promise((resolve) => {
        assert.equal((init.headers as Record<string, string>).Authorization, `Bearer token of ${user}`);
        assert.equal((init.headers as Record<string, string>)[PROTOCOL_HEADER], String(SYNC_PROTOCOL));
        answer = resolve;
        sent();
      }),
  });
  return {
    api,
    marked,
    signedOut,
    outdated: () => outdated,
    signIn: (id: string | null) => void (user = id),
    answer: (res: Response) => answer(res),
    /** Resolves once a call has gone out. */
    out: () => new Promise<void>((r) => (sent = r)),
  };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('every call names the protocol, and a 426 says the app is too old; a 503 for a server that is behind does not', async () => {
  const a = app(A);
  for (const [status, code, told] of [[503, SERVER_BEHIND, 0], [426, UPGRADE_REQUIRED, 1]] as const) {
    const out = a.out();
    const call = a.api('/v1/sync/pull', z.unknown());
    await out;
    a.answer(json(status, { error: status === 426 ? 'upgrade_required' : 'unavailable', code, message: 'no' }));
    await assert.rejects(call, (e: ApiError) => e.status === status && e.code === code);
    assert.equal(a.outdated(), told);
  }
  assert.deepEqual(a.signedOut, []);
});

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

/** An app on a server that answers from a list, with a sign-in server that answers `renewed`. */
function scripted(answers: Response[], renewed: CallSession) {
  let user: string | null = A;
  let token = 'old';
  const sent: string[] = [];
  let renewals = 0;
  const api = createApi({
    baseUrl: 'https://api.test',
    session: async () => (user ? { token, userId: user } : 'signed-out'),
    renew: async () => {
      renewals++;
      if (typeof renewed === 'object') token = renewed.token;
      return renewed;
    },
    signedInUser: () => user,
    forgetAccount: () => assert.fail('nothing is deleted'),
    outdated: () => assert.fail('the app is not too old'),
    signOut: async () => void (user = null),
    fetch: async (_url, init) => {
      sent.push((init.headers as Record<string, string>).Authorization!);
      return answers.shift() ?? assert.fail('one call too many');
    },
  });
  return { api, sent, user: () => user, renewals: () => renewals };
}
const refused = () => json(401, { error: 'unauthorized', message: 'Invalid or expired token' });

test('a refused token is renewed and the call made again: nobody is signed out', async () => {
  const s = scripted([refused(), json(200, { ok: true })], { token: 'new', userId: A });
  assert.deepEqual(await s.api('/v1/sync/push', z.object({ ok: z.boolean() }), { method: 'POST', body: '{"a":1}' }), { ok: true });
  assert.deepEqual(s.sent, ['Bearer old', 'Bearer new']);
  assert.equal(s.user(), A);
});

test('an API that refuses a new token too is an error, not a sign-out', async () => {
  const s = scripted([refused(), refused()], { token: 'new', userId: A });
  await assert.rejects(s.api('/v1/me', z.unknown()), (e: unknown) => e instanceof ApiError && e.status === 401);
  assert.equal(s.user(), A);
  assert.equal(s.renewals(), 1);
});

test('no answer from the sign-in server keeps the user; its refusal alone signs out', async () => {
  const offline = scripted([refused()], 'offline');
  await assert.rejects(offline.api('/v1/me', z.unknown()), (e: unknown) => e instanceof ApiError && e.status === 0);
  assert.equal(offline.user(), A);
  const over = scripted([refused()], 'signed-out');
  await assert.rejects(over.api('/v1/me', z.unknown()), (e: unknown) => e instanceof ApiError && e.status === 401);
  assert.equal(over.user(), null);
});

test("a server that couldn't check the token (503) changes nothing", async () => {
  const s = scripted([json(503, { error: 'unavailable', code: SIGN_IN_UNCHECKED, message: 'later' })], 'signed-out');
  await assert.rejects(s.api('/v1/me', z.unknown()), (e: unknown) => e instanceof ApiError && e.status === 503 && e.code === SIGN_IN_UNCHECKED);
  assert.equal(s.user(), A);
  assert.equal(s.renewals(), 0);
});
