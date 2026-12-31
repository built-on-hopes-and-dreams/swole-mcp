// Minimal react-native-reanimated for render tests: animated views are plain views, values are
// plain objects, and an animation is the value it ends on. `reduceMotion` sets what
// useReducedMotion returns.
import { createElement, useRef, type ComponentType, type ReactNode } from 'react';

type Props = { children?: ReactNode } & Record<string, unknown>;
const AnimatedView = ({ children, entering: _e, exiting: _x, ...props }: Props) => createElement('Animated.View', props, children);
// An animated version of any component is that component, given its props as they stand.
const createAnimatedComponent =
  <P extends object>(C: ComponentType<P>) =>
  ({ entering: _e, exiting: _x, ...props }: P & { entering?: unknown; exiting?: unknown }) =>
    createElement(C, props as P);
const AnimatedText = ({ children, ...props }: Props) => createElement('Animated.Text', props, children);
const Animated = { View: AnimatedView, Text: AnimatedText, createAnimatedComponent };
export default Animated;

export const motion = { reduce: false, /** How many animations were asked for. */ timings: 0 };
export const useReducedMotion = () => motion.reduce;
export function useSharedValue<T>(v: T) {
  const r = useRef<{ value: T } | null>(null);
  if (!r.current) r.current = { value: v };
  return r.current;
}
export const useAnimatedStyle = (f: () => object) => f();
export const makeMutable = <T,>(value: T) => ({ value });
export const cancelAnimation = () => {};
/** Where it ends, and its callback right after, as an animation nothing interrupts. */
export const withTiming = (v: number, _config?: object, done?: (finished: boolean) => void) => {
  motion.timings += 1;
  if (done) queueMicrotask(() => done(true));
  return v;
};
/** The end it is nearer to. */
export const interpolateColor = (v: number, _from: number[], colors: string[]) => colors[Math.round(v)];
export const useDerivedValue = <T,>(f: () => T) => ({ value: f() });
export const withSpring = (v: number) => v;
export const withDelay = (_ms: number, v: number) => v;
export const withSequence = (...v: number[]) => v[v.length - 1];
export const withRepeat = (v: number) => v;
const fade = { duration: () => fade };
export const FadeIn = fade;
export const FadeOut = fade;
/** Curves are never run here: any of them, however made, is just a value to pass on. */
const curve = () => curve;
export const Easing = { linear: curve, quad: curve, cubic: curve, in: curve, out: curve, inOut: curve, back: curve };
