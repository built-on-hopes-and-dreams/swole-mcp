import { Easing, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';

/** The start of a press-and-hold gesture: `hold` grows to 1 while the finger stays still for `ms`. It starts `after` a moment, so a tap or a scroll never flashes it. */
export const holdStart = (hold: SharedValue<number>, ms: number, after: number) => ({
  activateAfterLongPress: ms,
  onBegin: () => {
    'worklet';
    hold.value = 0;
    hold.value = withDelay(after, withTiming(1, { duration: ms - after, easing: Easing.linear }));
  },
});
