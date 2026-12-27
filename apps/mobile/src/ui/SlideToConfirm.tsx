import { useRef, useState } from 'react';
import { PanResponder, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { accentFill } from './energy';
import { FIXED_TEXT_MAX } from './cellSize';
import { ButtonLabel } from './Text';

/** The track's height, its outline included. */
const HEIGHT = 64;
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
  // A circle that fills the track inside its outline, so it ends exactly in the track's round end.
  const knobSize = HEIGHT - 2 * t.effects.stroke;
  const max = Math.max(0, track - 2 * t.effects.stroke - knobSize);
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
  const fill = useAnimatedStyle(() => ({ width: x.value + knobSize }));
  const hint = useAnimatedStyle(() => ({ opacity: max > 0 ? 1 - x.value / max : 1 }));

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setTrack(e.nativeEvent.layout.width)}
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityActions={[{ name: 'activate', label }]}
      onAccessibilityAction={() => (canConfirm && !canConfirm() ? onBlocked?.() : onConfirm())}
      style={{ height: HEIGHT, borderRadius: t.radius.field, borderWidth: t.effects.stroke, borderColor: color, justifyContent: 'center', overflow: 'hidden' }}
    >
      {/* Ends in the knob's own curve, so nothing of it shows past the knob. */}
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: t.radius.field, backgroundColor: color, opacity: 0.18 }, fill]} />
      <Animated.View style={[{ position: 'absolute', left: knobSize + t.space.md, right: t.space.md }, hint]} pointerEvents="none">
        <ButtonLabel adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ color }}>{label}</ButtonLabel>
      </Animated.View>
      <Animated.View
        {...responder.panHandlers}
        style={[{ width: knobSize, height: knobSize, borderRadius: t.radius.field, ...(tone === 'danger' ? { backgroundColor: color } : accentFill(t)), alignItems: 'center', justifyContent: 'center' }, knob]}
      >
        <Glyph name="arrow.forward" size={26} color={tone === 'danger' ? t.colors.canvas : t.colors.onAccent} />
      </Animated.View>
    </View>
  );
}
