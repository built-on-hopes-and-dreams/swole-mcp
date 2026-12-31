/// <reference types="node" />
// What waits to be sent shows in Your data, in words a person can act on, and nowhere else (ADR 0103).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { scope } from '../../../test/stubs/user-scope';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { Backup } from './Backup';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('everything sent says so; a change that waits is counted, with when it was made and a way to send it now', async (t) => {
  const { engine } = lifestyleEngine();
  scope.engine = engine;
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<Backup />)));
  t.after(() => act(async () => r.unmount()));
  const says = () => JSON.stringify(r.toJSON());
  assert.match(says(), /Everything is backed up/);
  assert.doesNotMatch(says(), /Back up now/);
  await act(async () => void (await engine.run('log_weight', { massKg: 80, at: '2026-12-20T07:00:00.000+05:30', method: 'manual', note: '' })));
  assert.match(says(), /1 change not backed up yet/);
  assert.match(says(), /Since \d+ \w+(?: \d+)?, \d+:\d+/);
  const now = r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Back up now')[0]!;
  await act(async () => now.props.onPress());
  assert.match(says(), /Try again in a moment|Everything is backed up/);
  assert.doesNotMatch(says(), /[Ss]erver|[Ss]ync/);
});
