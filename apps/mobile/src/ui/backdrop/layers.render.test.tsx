/// <reference types="node" />
// A backdrop over another one (a list open in a sheet) knows it, and stops when the one below goes or its screen is covered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useOverAnother, usePageCovered } from './layers';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const over: Record<string, boolean> = {};
function Layer({ name, live = true }: { name: string; live?: boolean }) {
  over[name] = useOverAnother(live);
  return null;
}

test('only a layer over another one counts as over', async (t) => {
  let r!: ReactTestRenderer;
  const show = (el: React.ReactElement) => act(async () => void (r ? r.update(el) : (r = create(el))));
  t.after(() => act(async () => r.unmount()));
  await show(<><Layer key="sheet" name="sheet" /></>);
  assert.equal(over.sheet, false);
  await show(<><Layer key="sheet" name="sheet" /><Layer key="list" name="list" /></>);
  assert.deepEqual([over.sheet, over.list], [false, true]);
  // The sheet's screen is covered: the list is the only layer on the screen in front.
  await show(<><Layer key="sheet" name="sheet" live={false} /><Layer key="list" name="list" /></>);
  assert.equal(over.list, false);
  // One closes as the next opens: the next stands alone.
  await show(<><Layer key="next" name="next" /></>);
  assert.equal(over.next, false);
});

test('the page is covered while any layer shows, and no longer', async (t) => {
  let covered = false;
  function Page() {
    covered = usePageCovered();
    return null;
  }
  let r!: ReactTestRenderer;
  const show = (el: React.ReactElement) => act(async () => void (r ? r.update(el) : (r = create(el))));
  t.after(() => act(async () => r.unmount()));
  await show(<><Page key="page" /></>);
  assert.equal(covered, false);
  await show(<><Page key="page" /><Layer key="sheet" name="sheet" /></>);
  assert.equal(covered, true);
  await show(<><Page key="page" /><Layer key="sheet" name="sheet" live={false} /></>);
  assert.equal(covered, false);
});
