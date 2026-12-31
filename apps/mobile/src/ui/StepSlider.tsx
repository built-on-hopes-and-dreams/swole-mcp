import { useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { haptic } from '../lib/haptics';
import { useTheme } from '../theme/ThemeProvider';
import { Display, Label } from './Text';

const KNOB = 28;
const TOUCH = 48;
const RAIL = 6;

/**
 * A few steps in order, on one line with a word for each: tapped or drawn along, it stands on the nearest step and says its word over the line.
 * Until it is touched it has no knob and says that nothing is set, so leaving it alone never answers. Only a sideways
 * drag takes it, so the sheet under it still scrolls and closes. Built on gesture-handler's pan, as the other sideways drags are.
 */
export function StepSlider({ label, words, value, onChange }: { label: string; /** One for each step, the first the lowest. */ words: readonly string[]; /** The step, from 0; null before one is picked. */ value: number | null; onChange: (step: number) => void }) {
  const t = useTheme();
  const last = words.length - 1;
  const [width, setWidth] = useState(0);
  const run = Math.max(0, width - KNOB);
  const at = useSharedValue(value ?? 0);
  const near = useSharedValue(value ?? -1);
  const pick = (i: number) => {
    if (i === latest.current.value) return;
    haptic('slot');
    latest.current.onChange(i);
  };
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const move = (i: number) => {
    at.value = withTiming(i, { duration: t.motion.base });
    near.value = i;
    pick(i);
  };
  const pan = usePanGesture({
    activeOffsetX: [-4, 4],
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      'worklet';
      if (!run) return;
      at.value = Math.max(0, Math.min(last, ((e.x - KNOB / 2) / run) * last));
      const i = Math.round(at.value);
      if (i === near.value) return;
      near.value = i;
      scheduleOnRN(pick, i);
    },
    onDeactivate: () => {
      'worklet';
      at.value = withTiming(Math.round(at.value), { duration: 120 });
    },
  });
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: (at.value / last) * run }] }), [last, run]);
  const filled = useAnimatedStyle(() => ({ width: (at.value / last) * run + KNOB / 2 }), [last, run]);
  const steps = useMemo(() => words.map((_, i) => KNOB / 2 + (i / last) * run - RAIL / 2), [words, last, run]);
  const set = value !== null;
  return (
    <View style={{ gap: t.space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: t.space.sm }}>
        <Label>{label}</Label>
        {set ? <Display size={t.type.section}>{words[value]}</Display> : <Label>Not set</Label>}
      </View>
      <GestureDetector gesture={pan}>
        <Pressable
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          onPress={(e) => {
            const x = e.nativeEvent.locationX;
            if (Number.isFinite(x) && run) move(Math.max(0, Math.min(last, Math.round(((x - KNOB / 2) / run) * last))));
          }}
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{ text: set ? words[value] : 'Not set' }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => move(value === null ? Math.floor(last / 2) : Math.max(0, Math.min(last, value + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))}
          style={{ height: TOUCH, justifyContent: 'center' }}
        >
          <View pointerEvents="none" style={{ height: RAIL, borderRadius: t.radius.pill, backgroundColor: t.colors.raised, overflow: 'hidden' }}>
            {set ? <Animated.View style={[{ height: RAIL, backgroundColor: t.colors.accent }, filled]} /> : null}
          </View>
          {width ? steps.map((left, i) => <View key={i} pointerEvents="none" style={{ position: 'absolute', left, width: RAIL, height: RAIL, borderRadius: t.radius.pill, backgroundColor: set && i <= value ? t.colors.onAccent : t.colors.inkMuted }} />) : null}
          {set && width ? <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, width: KNOB, height: KNOB, borderRadius: t.radius.pill, backgroundColor: t.colors.accent, borderWidth: t.size.line, borderColor: t.colors.ink }, knob]} /> : null}
        </Pressable>
      </GestureDetector>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Label style={{ fontSize: t.type.caption }}>{words[0]}</Label>
        <Label style={{ fontSize: t.type.caption }}>{words[last]}</Label>
      </View>
    </View>
  );
}
