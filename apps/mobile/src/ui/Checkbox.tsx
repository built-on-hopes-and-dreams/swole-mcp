import { useEffect, useRef } from 'react';
import { Pressable, type Insets } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { perfLap, perfStart } from '../lib/perf';

/** If the tick drawn on press never arrives as `checked`, take it back after this long. */
const UNCONFIRMED_MS = 5000;
/** The box's side. */
export const CHECKBOX = 32;

/**
 * Square tick box. Checked = solid fill in its tone: `success`, or `done` (green) for a finished set
 * (ADR 0042). Big hit area for sweaty thumbs.
 *
 * Ticking draws on the UI thread the moment the finger lifts: the fill and the popping tick are
 * animated values, set before the screen re-renders for the change. A busy JS thread (a long list
 * re-rendering) can then delay the rest of the row, but never the tick itself. `checked` stays the
 * truth: when it changes the box follows it, and a press that never turns into `checked` is undone.
 * Unticking is never drawn early, since it usually asks first.
 */
export function Checkbox({
  checked,
  onPress,
  label,
  size = CHECKBOX,
  tone = 'success',
  round = false,
  hitSlop = 8,
}: {
  checked: boolean;
  onPress: () => void;
  label: string;
  size?: number;
  tone?: 'success' | 'done';
  /** A circle, for the end of a pill. */
  round?: boolean;
  /** Where a finger may miss it: more in a slim row, up to the next one's. */
  hitSlop?: number | Insets;
}) {
  const t = useTheme();
  const radius = round ? size / 2 : t.radius.sm;
  const fillColor = tone === 'done' ? t.colors.done : t.colors.success;
  const tickColor = tone === 'done' ? t.colors.onDone : t.colors.onSuccess;
  const on = useSharedValue(checked ? 1 : 0);
  const scale = useSharedValue(1);
  const was = useRef(checked);
  const latest = useRef(checked);
  latest.current = checked;
  const undo = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const pop = () => {
    scale.value = 0.3;
    scale.value = withTiming(1, { duration: t.motion.base, easing: Easing.out(Easing.back(2)) });
  };

  useEffect(() => {
    if (checked === was.current) return;
    was.current = checked;
    clearTimeout(undo.current);
    // Already drawn by the press: just confirm. Otherwise (ticked elsewhere, reset) follow it.
    if (on.value !== (checked ? 1 : 0)) {
      on.value = checked ? 1 : 0;
      if (checked) pop();
    }
  }, [checked]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(undo.current), []);

  const fill = useAnimatedStyle(() => ({ opacity: on.value }));
  const tick = useAnimatedStyle(() => ({ opacity: on.value, transform: [{ scale: scale.value }] }));

  return (
    <Pressable
      // Dev timing: a late tick is either a late press (finger up → onPress) or a slow update after it.
      onPressIn={() => perfStart('checkbox')}
      onPress={() => {
        perfLap('checkbox', 'tick: finger down to press', true);
        // Drawn as ticked but not confirmed yet: a second tap would tick it again, not offer a reset.
        if (on.value === 1 && !latest.current) return;
        if (!latest.current) {
          on.value = 1;
          pop();
          clearTimeout(undo.current);
          undo.current = setTimeout(() => {
            if (!latest.current) on.value = 0;
          }, UNCONFIRMED_MS);
        }
        onPress();
      }}
      hitSlop={hitSlop}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: radius,
        borderWidth: t.effects.stroke,
        // Once confirmed, the border matches the fill, so no grey hairline shows at the corners.
        borderColor: checked ? fillColor : pressed ? t.colors.ink : t.colors.edge,
        backgroundColor: pressed ? t.colors.raised : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      })}
    >
      {/* The checked look, over the unchecked box: fill and border in the tone's colour. */}
      <Animated.View
        pointerEvents="none"
        style={[{ position: 'absolute', top: -t.effects.stroke, left: -t.effects.stroke, right: -t.effects.stroke, bottom: -t.effects.stroke, borderRadius: radius, backgroundColor: fillColor }, fill]}
      />
      <Animated.View pointerEvents="none" style={tick}>
        <Glyph name="check" size={size * 0.62} color={tickColor} />
      </Animated.View>
    </Pressable>
  );
}
