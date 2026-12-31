/// <reference types="node" />
// A number that rolls (ui/RollingFigure): it ends on the number it was given, whatever came before, and a screen reader hears none of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { motion } from '../../test/stubs/reanimated';
import { RollingFigure } from './RollingFigure';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LINE = 32;
/** What the strips stand at, and what stands still, read left to right. */
const reads = (r: ReactTestRenderer) =>
  r.root
    .findAll((n) => typeof n.type === 'string' && ((n.type as string) === 'Animated.View' || (n.children.length === 1 && typeof n.children[0] === 'string' && n.children[0].length === 1 && ![n.props.style].flat().some((s) => s?.opacity === 0))))
    .map((n) => ((n.type as unknown) === 'Animated.View' ? String(Math.round(-([n.props.style].flat() as { transform?: { translateY: number }[] }[]).find((x) => x.transform)!.transform![0]!.translateY / LINE) % 10) : n.children[0]))
    .join('');

for (const calm of [false, true])
  test(`it ends on the last number it was given${calm ? ', with reduced motion too' : ''}`, async (t) => {
    motion.reduce = calm;
    motion.timings = 0;
    t.after(() => (motion.reduce = false));
    let r!: ReactTestRenderer;
    await act(async () => void (r = create(<RollingFigure text="2" size={26} />)));
    t.after(() => act(async () => r.unmount()));
    for (const text of ['18,084 kg', '330 kg', '4 h 18 min', '18 min', '0 km', '5.2 km']) {
      await act(async () => r.update(<RollingFigure text={text} size={26} />));
      // The stub's animation has ended; the next render draws where.
      await act(async () => r.update(<RollingFigure text={text} size={26} />));
      assert.equal(reads(r), text);
    }
    assert.equal(motion.timings === 0, calm, 'with reduced motion nothing rolls');
    assert.equal(r.root.findAll((n) => typeof n.type === 'string')[0]!.props.importantForAccessibility, 'no-hide-descendants');
  });
