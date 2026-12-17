// Minimal react-native-reanimated for render tests: animated views are plain views, values are
// plain objects, and an animation is the value it ends on. `reduceMotion` sets what
// useReducedMotion returns.
import { createElement, useRef, type ReactNode } from 'react';

type Props = { children?: ReactNode } & Record<string, unknown>;
const AnimatedView = ({ children, entering: _e, exiting: _x, ...props }: Props) => createElement('Animated.View', props, children);
const Animated = { View: AnimatedView };
export default Animated;

export const motion = { reduce: false };
export const useReducedMotion = () => motion.reduce;
export function useSharedValue<T>(v: T) {
  const r = useRef<{ value: T } | null>(null);
  if (!r.current) r.current = { value: v };
  return r.current;
}
export const useAnimatedStyle = (f: () => object) => f();
export const cancelAnimation = () => {};
export const withTiming = (v: number) => v;
export const withDelay = (_ms: number, v: number) => v;
export const withSequence = (...v: number[]) => v[v.length - 1];
export const withRepeat = (v: number) => v;
const fade = { duration: () => fade };
export const FadeIn = fade;
export const FadeOut = fade;
