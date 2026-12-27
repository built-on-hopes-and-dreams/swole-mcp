import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CALL_MS, endingHttp, NoAnswerError, PIECE_MS } from './calls';

const answer = (text: () => Promise<string>) => ({ status: 200, headers: { get: () => 'x' }, text });

test('a call that gets no answer ends on a new connection, or when its time is up; the queue goes on either way', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const again = new Set<() => void>();
  const signals: AbortSignal[] = [];
  let body: () => Promise<string> = () => new Promise(() => {});
  const http = endingHttp({
    // A client that never heeds its signal.
    fetch: (url, { signal }) => (signals.push(signal), url === 'answers' ? Promise.resolve(answer(body)) : new Promise(() => {})),
    onReconnect: (fn) => (again.add(fn), () => again.delete(fn)),
  });

  const lost = http('PATCH', 'quiet', {}, new Uint8Array(1));
  for (const fn of [...again]) fn();
  await assert.rejects(lost, NoAnswerError);
  assert.equal(signals[0]!.aborted, true);

  let over = '';
  const small = http('HEAD', 'quiet', {}).catch(() => (over = 'small'));
  const piece = http('PATCH', 'quiet', {}, new Uint8Array(1)).catch(() => (over = 'piece'));
  t.mock.timers.tick(CALL_MS);
  await small;
  assert.equal(over, 'small', 'a piece of a file may take longer');
  t.mock.timers.tick(PIECE_MS - CALL_MS);
  await piece;

  // Headers that came and words that never do are no answer either.
  const half = http('POST', 'answers', {});
  await Promise.resolve();
  for (const fn of [...again]) fn();
  await assert.rejects(half, NoAnswerError);

  body = async () => 'made';
  const r = await http('POST', 'answers', {});
  assert.deepEqual([r.status, r.header('location'), await r.text()], [200, 'x', 'made']);
  assert.equal(signals.at(-1)!.aborted, false);
  assert.equal(again.size, 0, 'nothing is left listening');
});
