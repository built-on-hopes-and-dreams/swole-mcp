import { useRef, useState } from 'react';
import { PanResponder, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { accentFill } from './energy';
import { FIXED_TEXT_MAX } from './cellSize';
import { ButtonLabel } from './Text';

const KNOB = 64;
const THRESHOLD = 0.88;

/**
 * Drag the knob to the end to confirm. For actions that should not happen by a stray tap
 * (ending a workout). Lets go early → springs back. `canConfirm` returning false also springs back
 * and calls `onBlocked` (e.g. shake the field that is missing). Built on PanResponder so it needs
 * no extra native module.
 */
export function SlideToConfirm({
  label,
  onConfirm,
  tone = 'accent',
  canConfirm,
  onBlocked,
}: {
  label: string;
  onConfirm: () => void;
  tone?: 'accent' | 'danger';
  canConfirm?: () => boolean;
  onBlocked?: () => void;
}) {
  const t = useTheme();
  const color = tone === 'danger' ? t.colors.danger : t.colors.accent;
  const x = useSharedValue(0);
  const [track, setTrack] = useState(0);
  const max = Math.max(0, track - KNOB);
  const done = useRef(false);
  const maxRef = useRef(0);
  maxRef.current = max;
  const gate = useRef({ canConfirm, onBlocked });
  gate.current = { canConfirm, onBlocked };

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => {
        if (!done.current) x.value = Math.max(0, Math.min(maxRef.current, g.dx));
      },
      onPanResponderRelease: (_e, g) => {
        if (done.current) return;
        if (maxRef.current > 0 && g.dx >= maxRef.current * THRESHOLD) {
          if (gate.current.canConfirm && !gate.current.canConfirm()) {
            x.value = withTiming(0, { duration: 260, easing: Easing.out(Easing.back(1.4)) });
            gate.current.onBlocked?.();
            return;
          }
          done.current = true;
          x.value = withTiming(maxRef.current, { duration: 120 }, (fin) => {
            if (fin) scheduleOnRN(onConfirm);
          });
        } else x.value = withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) });
      },
    }),
  ).current;

  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const fill = useAnimatedStyle(() => ({ width: x.value + KNOB }));
  const hint = useAnimatedStyle(() => ({ opacity: max > 0 ? 1 - x.value / max : 1 }));

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setTrack(e.nativeEvent.layout.width)}
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityActions={[{ name: 'activate', label }]}
      onAccessibilityAction={() => (canConfirm && !canConfirm() ? onBlocked?.() : onConfirm())}
      style={{ height: KNOB, borderRadius: t.radius.sm, borderWidth: t.effects.stroke, borderColor: color, justifyContent: 'center', overflow: 'hidden' }}
    >
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: color, opacity: 0.18 }, fill]} />
      <Animated.View style={[{ position: 'absolute', left: KNOB + t.space.md, right: t.space.md }, hint]} pointerEvents="none">
        <ButtonLabel adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ color }}>{label}</ButtonLabel>
      </Animated.View>
      <Animated.View
        {...responder.panHandlers}
        style={[{ width: KNOB, height: KNOB - 2 * t.effects.stroke, borderRadius: t.radius.sm - t.effects.stroke, ...(tone === 'danger' ? { backgroundColor: color } : accentFill(t)), alignItems: 'center', justifyContent: 'center' }, knob]}
      >
        <Glyph name="arrow.forward" size={26} color={tone === 'danger' ? t.colors.canvas : t.colors.onAccent} />
      </Animated.View>
    </View>
  );
}
