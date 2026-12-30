import { Easing, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';

export interface Hold {
  /** Held this long, it takes. */
  ms: number;
  /** It shows from here on. */
  after: number;
}

/** A gesture's `onBegin` for a press and hold: `hold` grows to 1 while the finger stays still. It starts a moment late, so a tap or a scroll never flashes it. */
export const growHold = (hold: SharedValue<number>, { ms, after }: Hold) => () => {
  'worklet';
  hold.value = 0;
  hold.value = withDelay(after, withTiming(1, { duration: ms - after, easing: Easing.linear }));
};
