import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { haptic } from '../lib/haptics';
import { useTheme } from '../theme/ThemeProvider';
import { FIXED_TEXT_MAX } from './cellSize';
import { GroupRow, usePlace } from './FormGroup';
import { controlRadius, inner, tuck } from './nest';

/**
 * One of a few short choices, side by side in one row (days shown, the unit system). A rounded track with a pill in it that
 * slides to the choice from wherever it is, on the UI thread from the moment of the tap, or under a finger drawn across; each name takes
 * the accent as the pill comes over it. In a card (`inCard`; `top` when it opens the card) or a group's row the track is tucked
 * into the corners (ui/nest).
 */
export function Segmented<V extends string | number>({
  label,
  options,
  value,
  onChange,
  inCard,
  inSheet,
}: {
  label: string;
  /** `says`: what a screen reader hears when the short label is not enough. */
  options: readonly { value: V; label: string; says?: string }[];
  value: V;
  /** A change that is stored and may be refused gives its promise back: null for refused, and the pill returns to what still holds. */
  onChange: (value: V) => unknown;
  inCard?: boolean | 'top';
  /** Straight on a sheet, whose colour a track of its own would be lost in. */
  inSheet?: boolean;
}) {
  const t = useTheme();
  const inRow = usePlace() === 'group';
  const radius = controlRadius(t);
  const chosen = options.findIndex((o) => o.value === value);
  const last = options.length - 1;
  // Where the pill is, in buttons from the first.
  const at = useSharedValue(chosen);
  const [cell, setCell] = useState(0);
  const row = useRef<ComponentRef<typeof View>>(null);
  // Known before the first frame is drawn, so the pill never comes in late.
  const measure = useCallback(() => row.current?.measure((_x, _y, width) => setCell((width - 2 * t.space.xs) / (last + 1))), [last, t.space.xs]);
  useLayoutEffect(measure, [measure]);
  // Chosen elsewhere: the pill goes where the value is.
  useEffect(() => {
    at.value = withTiming(chosen, { duration: t.motion.base });
  }, [at, chosen, t.motion.base]);
  const pick = (i: number) => {
    const o = options[i]!;
    if (o.value === value) return;
    haptic('go');
    const stored = onChange(o.value);
    if (stored instanceof Promise)
      void stored.then((done) => {
        if (done === null) at.value = withTiming(now.current, { duration: t.motion.base });
      });
  };
  const now = useRef(chosen);
  now.current = chosen;
  const latest = useRef(pick);
  latest.current = pick;
  const done = (i: number) => latest.current(i);
  const drag = usePanGesture({
    activeOffsetX: [-10, 10],
    failOffsetY: [-10, 10],
    onUpdate: (e) => {
      'worklet';
      if (cell) at.value = Math.max(0, Math.min(last, e.x / cell - 0.5));
    },
    onDeactivate: () => {
      'worklet';
      const to = Math.round(at.value);
      at.value = withTiming(to, { duration: 200 });
      scheduleOnRN(done, to);
    },
  });
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: at.value * cell }] }), [cell]);
  const frame = {
    borderRadius: radius,
    backgroundColor: inCard || inRow || inSheet ? t.colors.canvas : t.colors.surface,
    padding: t.space.xs,
    marginHorizontal: inCard || inRow ? tuck(t) : 0,
    marginTop: inCard === 'top' ? tuck(t) : inRow ? t.space.nest - t.space.sm : 0,
    marginBottom: inRow ? t.space.nest - t.space.sm : 0,
  };
  const track = (
    <GestureDetector gesture={drag}>
      <View ref={row} collapsable={false} onLayout={measure} accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', ...frame }}>
        {cell ? <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: t.space.xs, top: t.space.xs, bottom: t.space.xs, width: cell, borderRadius: inner(radius, t.space.xs), backgroundColor: t.colors.accentSoft }, slide]} /> : null}
        {options.map((o, i) => (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: i === chosen }}
            accessibilityLabel={o.says ?? o.label}
            hitSlop={4}
            onPress={() => {
              at.value = withTiming(i, { duration: t.motion.base });
              pick(i);
            }}
            style={{ flex: 1, minHeight: 36, paddingVertical: t.space.sm, paddingHorizontal: t.space.xs, alignItems: 'center', justifyContent: 'center' }}
          >
            <Name text={o.label} i={i} at={at} />
          </Pressable>
        ))}
      </View>
    </GestureDetector>
  );
  return <GroupRow control>{track}</GroupRow>;
}

function Name({ text, i, at }: { text: string; i: number; at: SharedValue<number> }) {
  const t = useTheme();
  const { accent, inkMuted } = t.colors;
  const color = useAnimatedStyle(() => ({ color: interpolateColor(Math.min(1, Math.abs(at.value - i)), [0, 1], [accent, inkMuted]) }), [accent, inkMuted, i]);
  return (
    <Animated.Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={FIXED_TEXT_MAX} style={[{ fontFamily: t.fonts.body, fontWeight: '700', fontSize: t.type.detail, lineHeight: 17 }, color]}>
      {text}
    </Animated.Text>
  );
}
