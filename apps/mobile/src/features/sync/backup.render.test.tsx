/// <reference types="node" />
// What waits to be sent shows in Your data, in words a person can act on, and nowhere else (ADR 0103).
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { scope } from '../../../test/stubs/user-scope';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { Backup } from './Backup';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const shown = async (t: TestContext, engine: ReturnType<typeof lifestyleEngine>['engine']) => {
  scope.engine = engine;
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<Backup />)));
  t.after(() => act(async () => r.unmount()));
  return { says: () => JSON.stringify(r.toJSON()), press: (label: string) => act(async () => r.root.findAll((n) => typeof n.type === 'string' && String(n.props.accessibilityLabel).startsWith(label))[0]!.props.onPress()) };
};

test('nothing waiting says so; a change that waits is counted, with a way to send it now that says what to do when it fails', async (t) => {
  const { engine } = lifestyleEngine();
  const page = await shown(t, engine);
  assert.match(page.says(), /Everything is backed up/);
  assert.doesNotMatch(page.says(), /Back up now/);
  await act(async () => void (await engine.run('log_weight', { massKg: 80, at: '2026-12-20T07:00:00.000+05:30', method: 'manual', note: '' })));
  assert.match(page.says(), /1 change not backed up yet/);
  await page.press('Back up now');
  assert.match(page.says(), /Not yet\. Try again in a moment\./);
  assert.doesNotMatch(page.says(), /Everything is backed up|[Ss]erver|[Ss]ync/);
});

test('a photo still to upload, or a change that was refused, is never called backed up', async (t) => {
  const { engine, sql } = lifestyleEngine();
  const page = await shown(t, engine);
  await act(async () => engine.drafts.put('photo-upload', 'queue', [{ photoId: 'p' }]));
  assert.match(page.says(), /1 photo or video not backed up yet/);
  assert.doesNotMatch(page.says(), /Everything is backed up/);
  await act(async () => engine.drafts.put('photo-upload', 'queue', []));
  assert.match(page.says(), /Everything is backed up/);
  sql.runSync('INSERT INTO _rejected (change_id, command, input, error, at) VALUES (?, ?, ?, ?, ?)', 'c1', 'update_profile', '{}', '{"error":"invalid","message":"No","detail":{}}', '2026-12-20T07:00:00.000Z');
  const again = await shown(t, engine);
  assert.match(again.says(), /1 change didn't save/);
  assert.doesNotMatch(again.says(), /Everything is backed up/);
});
