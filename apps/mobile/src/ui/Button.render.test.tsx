/// <reference types="node" />
// The kit's buttons rendered in Node (ADR 0032): the primary action fires with a firm haptic, and
// a press shows in its fill even when reduced motion keeps it still.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ReactElement } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { PrimaryButton } from './Button';
import { played } from '../../test/stubs/haptics';
import { motion } from '../../test/stubs/reanimated';
import { volt } from '../theme/volt';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const render = (el: ReactElement) => {
  let r!: ReactTestRenderer;
  act(() => {
    r = create(el);
  });
  return r;
};

const face = (root: ReactTestInstance) => root.find((n) => n.props.accessibilityRole === 'button' && Array.isArray(n.props.style));
const fill = (n: ReactTestInstance) => Object.assign({}, ...(n.props.style as object[]).filter(Boolean)) as { backgroundColor?: string; backgroundImage?: string };

test('the primary action plays the firm haptic, then runs', () => {
  played.length = 0;
  let ran = 0;
  const r = render(<PrimaryButton label="Start" onPress={() => ran++} />);
  act(() => face(r.root).props.onPress({}));
  assert.deepEqual(played, ['go']);
  assert.equal(ran, 1);
});

test('with reduced motion a press still shows: the gradient flattens to its second stop', () => {
  motion.reduce = true;
  try {
    const r = render(<PrimaryButton label="Start" />);
    assert.match(fill(face(r.root)).backgroundImage ?? '', /linear-gradient/);
    act(() => face(r.root).props.onPressIn({}));
    assert.equal(fill(face(r.root)).backgroundColor, volt.colors.accentEnd);
    assert.equal(fill(face(r.root)).backgroundImage, undefined);
    act(() => face(r.root).props.onPressOut({}));
    assert.match(fill(face(r.root)).backgroundImage ?? '', /linear-gradient/);
  } finally {
    motion.reduce = false;
  }
});
