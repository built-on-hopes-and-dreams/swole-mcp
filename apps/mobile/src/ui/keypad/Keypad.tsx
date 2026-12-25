import { FIXED_TEXT_MAX } from '../cellSize';
import { createContext, use, useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, useTapGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { scheduleOnRN } from 'react-native-worklets';
import { claimTouch } from '../focus/BlurOutside';
import { haptic } from '../../lib/haptics';
import { keypad } from './keypadState';
import type { KeypadKey } from './fields';
import { accentFill, glow } from '../energy';
import { Display, Label } from '../Text';

/**
 * The app's own number pad, for the native keypad fields (modules/keypad-field, ADR 0016): they
 * never open the system keyboard; focusing one slides this pad up instead.
 *
 * Keys carry no field: each key is a UI-thread tap that sends its key to the native side, which
 * edits whichever field Android has focused when the key arrives, at that field's selection. The
 * pad only re-renders when `keypad.pad()` changes (up or down, the focused field's keys), which
 * follows native focus (ui/keypad/fields.ts).
 */
export type { KeypadKey };
type PadKey = KeypadKey;

const ROW = 54;
const GAP = 6;
const BAR = 44;
export const KEYPAD_ROWS_HEIGHT = BAR + ROW * 4 + GAP * 5;

const subscribePad = (fn: () => void) => keypad.subscribePad(fn);
const padState = () => keypad.pad();
/** Stable for the lifetime of the app: the keys' worklets capture it once. */
const pressKey = (k: PadKey) => {
  haptic('key');
  keypad.press(k);
};
const closePad = () => {
  haptic('key');
  keypad.close();
};

interface Host {
  /** The pad is showing (stays true while moving between fields). */
  open: boolean;
  /** Pad height incl. the bottom inset. */
  height: number;
  /** 0 = hidden, 1 = fully up; animates with the pad's slide. */
  shown: SharedValue<number>;
}
const HostContext = createContext<Host | null>(null);
/** Pad open/height for scroll views. Changes only when the pad opens or closes. */
export const useKeypadHost = () => use(HostContext);

/**
 * Draws `keypad.pad()` and nothing else: whether the pad is up, and the last field's keys. The pad
 * is always mounted; opening and closing only animate it, and each change restarts the slide
 * toward its target, so it can't stop half-way.
 */
export function KeypadHost({ children }: { children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const height = KEYPAD_ROWS_HEIGHT + insets.bottom;
  const pad = useSyncExternalStore(subscribePad, padState);
  const shown = useSharedValue(0);

  useEffect(() => {
    shown.value = pad.open
      ? withTiming(1, { duration: t.motion.base, easing: Easing.out(Easing.cubic) })
      : withTiming(0, { duration: t.motion.fast, easing: Easing.in(Easing.quad) });
  }, [pad.open, shown, t.motion.base, t.motion.fast]);

  useEffect(() => {
    if (!pad.open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closePad();
      return true;
    });
    return () => sub.remove();
  }, [pad.open]);

  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - shown.value) * height }] }));
  const host = useRef<Host>({ open: pad.open, height, shown });
  if (host.current.open !== pad.open || host.current.height !== height) host.current = { open: pad.open, height, shown };

  return (
    <HostContext value={host.current}>
      {children}
      <Animated.View
        pointerEvents={pad.open ? 'auto' : 'none'}
        onTouchStart={claimTouch}
        style={[
          {
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height,
            paddingBottom: insets.bottom,
            backgroundColor: t.colors.canvas,
            borderTopWidth: 2,
            borderColor: t.colors.accent,
            ...glow(t, 'md'),
          },
          slide,
        ]}
      >
        <Pad label={pad.label} extra={pad.extra} step={pad.step} />
      </Animated.View>
    </HostContext>
  );
}

/** Next field (the bar's Next), on into the next set at the end of one. */
const move = (dir: 1 | -1) => {
  haptic('key');
  keypad.move(dir);
};
/** The arrows: the same column in the next or previous set (ADR 0039). */
const moveSet = (dir: 1 | -1) => {
  haptic('key');
  keypad.moveSet(dir);
};

function Pad({ label, extra, step }: { label: string; extra: 'dot' | 'sep' | null; step: number }) {
  const t = useTheme();
  const stepText = formatStep(step);
  return (
    <View style={{ flex: 1, paddingHorizontal: GAP, gap: GAP }}>
      <View style={{ height: BAR, flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
        <BarButton glyph="chevron.down" flip label="Previous set" onPress={() => moveSet(-1)} />
        <BarButton glyph="chevron.down" label="Next set" onPress={() => moveSet(1)} />
        <Label tone="accent" style={{ flex: 1, marginLeft: t.space.sm }} numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>
          {label}
        </Label>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next field"
          onPress={() => move(1)}
          hitSlop={8}
          style={{ paddingHorizontal: t.space.md, height: BAR, justifyContent: 'center' }}
        >
          <Label tone="accent" maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ fontSize: 13 }}>
            Next
          </Label>
        </Pressable>
      </View>
      {[
        ['1', '2', '3'],
        ['4', '5', '6'],
        ['7', '8', '9'],
      ].map((row, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: GAP }}>
          {row.map((d) => (
            <Key key={d} k={d as PadKey} label={d} />
          ))}
          {i === 0 ? (
            <Key k="back" hold="clear" accessibilityLabel="Delete">
              <Glyph name="arrow.back" size={22} color={t.colors.ink} />
            </Key>
          ) : step > 0 ? (
            <Key k={i === 1 ? 'down' : 'up'} small label={`${i === 1 ? '−' : '+'}${stepText}`} accessibilityLabel={`${i === 1 ? 'Minus' : 'Plus'} ${stepText}`} />
          ) : (
            <View style={{ flex: 1 }} />
          )}
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: GAP }}>
        {extra ? <Key k="extra" label={extra === 'dot' ? '.' : '␣'} accessibilityLabel={extra === 'dot' ? 'Decimal point' : 'Next part'} /> : <View style={{ flex: 1 }} />}
        <Key k="0" label="0" />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Done"
          onPress={closePad}
          style={({ pressed }) => ({ flex: 2, height: ROW, borderRadius: t.radius.field, alignItems: 'center', justifyContent: 'center', ...accentFill(t, pressed), ...glow(t, pressed ? 'sm' : 'md') })}
        >
          <Display size={t.type.button} tone="onAccent" maxFontSizeMultiplier={FIXED_TEXT_MAX}>
            Done
          </Display>
        </Pressable>
      </View>
    </View>
  );
}

/** One key: a UI-thread tap. Touch-down sends the key; `hold` fires after 500 ms held down. */
function Key({
  k,
  hold,
  label,
  children,
  small,
  accessibilityLabel,
}: {
  k: PadKey;
  hold?: PadKey;
  label?: string;
  children?: ReactNode;
  small?: boolean;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const down = useSharedValue(0);
  const held = useSharedValue(0);
  const tap = useTapGesture({
    maxDuration: 100_000, // a long hold is still this key (and may trigger `hold`)
    maxDistance: 40,
    onBegin: () => {
      'worklet';
      scheduleOnRN(pressKey, k);
      down.value = 1;
      if (hold) {
        held.value = 0;
        held.value = withDelay(500, withTiming(1, { duration: 0 }, (finished) => {
          if (finished) scheduleOnRN(pressKey, hold);
        }));
      }
    },
    onFinalize: () => {
      'worklet';
      cancelAnimation(held);
      down.value = withTiming(0, { duration: 120 });
    },
  });
  const highlight = useAnimatedStyle(() => ({ opacity: down.value }));
  return (
    <GestureDetector gesture={tap}>
      <View
        accessible
        accessibilityRole="keyboardkey"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={() => pressKey(k)}
        style={{ flex: 1, height: ROW, borderRadius: t.radius.field, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: t.colors.raised }}
      >
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: t.colors.accentSoft, borderWidth: t.effects.stroke, borderColor: t.colors.accent, borderRadius: t.radius.field }, highlight]} />
        {children ?? <Display size={small ? 18 : 24} tabular maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ color: t.colors.ink }}>{label}</Display>}
      </View>
    </GestureDetector>
  );
}

function BarButton({ glyph, flip, label, onPress }: { glyph: 'chevron.down'; flip?: boolean; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={({ pressed }) => ({ width: 40, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: t.radius.field, backgroundColor: pressed ? t.colors.raised : 'transparent' })}>
      <View style={flip ? { transform: [{ rotate: '180deg' }] } : undefined}>
        <Glyph name={glyph} size={18} color={t.colors.ink} />
      </View>
    </Pressable>
  );
}

const formatStep = (s: number) => (Number.isInteger(s) ? String(s) : s.toFixed(1));

