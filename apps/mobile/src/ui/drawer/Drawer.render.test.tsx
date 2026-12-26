/// <reference types="node" />
// A drawer and the phone's Back button, in a stack that behaves as the app's does (expo-router's own StackRouter).
// A drawer must never slide away and keep its route: it would lie over the app unseen and take every touch.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StackRoot, nav } from '../../../test/stubs/expo-router';
import { back } from '../../../test/stubs/react-native';
import { Drawer, useDrawer } from './Drawer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let close: (after?: () => void) => void = () => {};
function Content() {
  close = useDrawer().close;
  return null;
}
const screens = {
  library: () => null,
  'exercise/[id]': () => (
    <Drawer>
      <Content />
    </Drawer>
  ),
  'workout/history/[id]': () => null,
};
let r: ReactTestRenderer;
/** Each opened over the one before, as a finger does it: who listens to Back first depends on it. */
const start = async (first: keyof typeof screens, ...then: (keyof typeof screens)[]) => {
  await act(async () => {
    nav.start(Object.keys(screens), first);
    r = create(<StackRoot screens={screens} />);
  });
  for (const name of then) await act(async () => nav.push(name));
};
const press = () => act(async () => void back.press());
afterEach(() => act(async () => r.unmount()));

test('Back on a page opened from a drawer closes that page, then the drawer', async () => {
  await start('library', 'exercise/[id]', 'workout/history/[id]');
  await press();
  assert.deepEqual(nav.names(), ['library', 'exercise/[id]']);
  await press();
  assert.deepEqual(nav.names(), ['library']);
});

test('a drawer that closes as a page opens over it removes itself, not that page', async () => {
  await start('library', 'exercise/[id]');
  await act(async () => {
    close();
    nav.push('workout/history/[id]');
  });
  assert.deepEqual(nav.names(), ['library', 'workout/history/[id]']);
});

test('what follows a close runs on the stack without the drawer', async () => {
  await start('library', 'exercise/[id]');
  let then: string[] = [];
  await act(async () => close(() => (then = nav.names())));
  assert.deepEqual(then, ['library']);
});
