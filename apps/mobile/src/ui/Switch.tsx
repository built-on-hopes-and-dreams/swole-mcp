import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';

/** The track's height, a pill's, and its width. */
export const SWITCH = 32;
const WIDTH = 52;
/** The knob, and the gap that is the same all the way round it. */
const KNOB = 22;
const GAP = (SWITCH - KNOB) / 2;

/**
 * Something that is on or off (ADR 0090). Off: an outline with its knob at the start. On: filled with the accent, the
 * knob at the end. It only shows the state; the row it stands in (ToggleRow) is the control, so it always follows `on`
 * and a change that is refused never shows as made. `still`: it can't be changed now.
 */
export function Switch({ on, still = false }: { on: boolean; still?: boolean }) {
  const t = useTheme();
  const at = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    at.value = withTiming(on ? 1 : 0, { duration: t.motion.base });
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  const { accent, onAccent, edge, inkMuted } = t.colors;
  const fill = useAnimatedStyle(() => ({ opacity: at.value }));
  const knob = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(at.value, [0, 1], [inkMuted, onAccent]),
    transform: [{ translateX: at.value * (WIDTH - 2 * GAP - KNOB) }],
  }));
  return (
    <View pointerEvents="none" style={{ width: WIDTH, height: SWITCH, opacity: still ? t.effects.faded : 1 }}>
      <View style={{ position: 'absolute', inset: 0, borderRadius: t.radius.pill, borderWidth: t.effects.stroke, borderColor: edge }} />
      <Animated.View style={[{ position: 'absolute', inset: 0, borderRadius: t.radius.pill, backgroundColor: accent }, fill]} />
      <Animated.View style={[{ position: 'absolute', top: GAP, left: GAP, width: KNOB, height: KNOB, borderRadius: t.radius.pill }, knob]} />
    </View>
  );
}
