// Stepping through days never moves what is under the finger: "Today" keeps its place while it is hidden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { PeriodHeader } from './PeriodHeader';

const noop = () => {};
const shape = (n: unknown): unknown => (Array.isArray(n) ? n.map(shape) : n && typeof n === 'object' && 'type' in n ? [(n as { type: string }).type, shape((n as { children?: unknown }).children)] : typeof n);

test('the same parts in the same places with and without Today, which can be pressed only while it shows', async (t) => {
  const draw = async (shown: boolean) => {
    let r!: ReactTestRenderer;
    await act(async () => void (r = create(<PeriodHeader title="Wed, September 30" onTitle={noop} home={{ label: 'Today', shown, onPress: noop }} back={{ label: 'Day before', onPress: noop }} next={{ label: 'Day after', disabled: !shown, onPress: noop }} />)));
    t.after(() => act(async () => r.unmount()));
    return r;
  };
  const [on, off] = [await draw(true), await draw(false)];
  assert.deepEqual(shape(on.toJSON()), shape(off.toJSON()));
  assert.equal(off.root.findAll((n) => n.props?.pointerEvents === 'none').length > 0, true);
  assert.equal(on.root.findAll((n) => n.props?.pointerEvents === 'none').length, 0);
});
