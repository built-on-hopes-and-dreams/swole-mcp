/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useSheetMotion, type SheetMotion } from './sheetMotion';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('a sheet closed before it was laid out stays closed: its first layout does not open it again', async (t) => {
  let m!: SheetMotion;
  let closed = 0;
  function Sheet() {
    m = useSheetMotion({ onClosed: () => closed++ });
    return null;
  }
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<Sheet />)));
  t.after(() => act(async () => r.unmount()));
  await act(async () => {
    m.close();
    m.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 300 } } } as never);
  });
  assert.notEqual(m.off.value, 0);
  assert.equal(m.shown.value, 0);
  assert.equal(closed, 1);
  assert.ok(m.gone, 'it takes no more touches: a second tap on Save saves nothing');
});
