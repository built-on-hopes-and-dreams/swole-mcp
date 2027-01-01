/// <reference types="node" />
// The import's tile and page are there only when the server says so (ADR 0117): nothing shows while it hasn't answered,
// can't be reached or says no, and what it last said holds without a connection.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import type { SwoleGptAccess } from '@swole/shared';
import { server } from '../../../test/stubs/api-client';
import { ApiError } from '../../api/request';
import { TileGrid } from '../../ui/TileGrid';
import { OnlyIfOpen, useImportTile } from './access';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Profile = () => <TileGrid tiles={[{ key: 'units', glyph: 'ruler', title: 'Units', onPress: () => {} }, ...useImportTile()]} />;
const Page = () => <OnlyIfOpen>{'the import'}</OnlyIfOpen>;
const turn = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));

/** Draws both over a server that answers so, and gives what each shows at first and once it has answered. */
async function shown(t: TestContext, answer: () => unknown, last?: SwoleGptAccess) {
  // It answers once what shows at first has been looked at, however long the drawing took.
  let asked!: () => void;
  const looked = new Promise<void>((done) => (asked = done));
  server.answer = async (method, path) => {
    assert.equal(`${method} ${path}`, 'GET /v1/swolegpt/access');
    await looked;
    return answer();
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  if (last) qc.setQueryData(['swolegpt-access'], last);
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<QueryClientProvider client={qc}><Profile /><Page /></QueryClientProvider>)));
  t.after(() => act(async () => (r.unmount(), qc.clear())));
  const now = () => {
    const all = JSON.stringify(r.toJSON());
    assert.ok(all.includes('Units'));
    return { tile: all.includes('SwoleGPT'), page: all.includes('the import'), home: r.root.findAll((n) => n.props.href === '/').length > 0 };
  };
  const first = now();
  asked();
  // Until it has answered, or for long enough to see that it doesn't.
  for (let i = 0; i < 10 && (i === 0 || qc.isFetching()); i++) await turn();
  return { first, then: now() };
}
const NOTHING = { tile: false, page: false, home: true };
const THERE = { tile: true, page: true, home: false };
const unreachable = () => {
  throw new ApiError(0, 'Offline');
};

test('it shows for those the server lets in, and for those with something to undo', async (t) => {
  for (const access of ['open', 'undo'] as const) assert.deepEqual((await shown(t, () => ({ access }))).then, THERE, access);
});

test('it doesn’t show for anyone else, and nothing flashes by', async (t) => {
  const waiting = await shown(t, () => new Promise(() => {}));
  assert.deepEqual([waiting.first, waiting.then], [{ ...NOTHING, home: false }, { ...NOTHING, home: false }]);
  const no = await shown(t, () => ({ access: 'none' }));
  assert.deepEqual([no.first.tile, no.then], [false, NOTHING]);
  // Refused, not there, or an answer that means nothing: no error, no tile.
  for (const broken of [unreachable, () => { throw new ApiError(404, ''); }, () => ({ access: 'maybe' })]) assert.deepEqual((await shown(t, broken)).then, NOTHING);
});

test('without a connection it is what the server last said', async (t) => {
  assert.deepEqual(await shown(t, unreachable, 'open'), { first: THERE, then: THERE });
  assert.deepEqual(await shown(t, unreachable, 'none'), { first: NOTHING, then: NOTHING });
  onlineManager.setOnline(false);
  t.after(() => onlineManager.setOnline(true));
  assert.deepEqual(await shown(t, unreachable), { first: NOTHING, then: NOTHING });
});

test('taken off the list, it goes with the server’s next answer', async (t) => {
  assert.deepEqual(await shown(t, () => ({ access: 'none' }), 'open'), { first: THERE, then: NOTHING });
});
