import { createContext, use, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { BackHandler, Pressable, TextInput, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { GestureDetector, useTapGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardController } from 'react-native-keyboard-controller';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { scheduleOnRN } from 'react-native-worklets';
import { claimTouch } from '../focus/BlurOutside';
import { keypad, type PadKey } from './controller';
import { Display, Label } from '../Text';

/**
 * The app's own number pad. Numeric fields never open the system keyboard
 * (TextInput `showSoftInputOnFocus={false}`); activating one slides this pad up instead.
 *
 * Routing (ADR 0014): `ui/keypad/controller` is the one source of truth for which field is active
 * and what each field holds. Keys carry no field: each key is a UI-thread tap that sends its key to
 * `keypad.press`, which edits whatever field is active when the key arrives. So the keys' gestures
 * never change, and a key can't land in the field that was active when the pad last rendered.
 * The pad itself only re-renders when the active field changes (label, extra key, step keys).
 */
export type { KeypadKey } from './applyKey';

const ROW = 54;
const GAP = 6;
const BAR = 44;
export const KEYPAD_ROWS_HEIGHT = BAR + ROW * 4 + GAP * 5;

/** For BlurOutside: is a keypad field active (then there is no system keyboard to watch)? */
export const keypadActive = () => keypad.active() !== null;

const subscribePad = (fn: () => void) => keypad.subscribePad(fn);
const activeId = () => keypad.active();
/** Stable for the lifetime of the app: the keys' worklets capture it once. */
const pressKey = (k: PadKey) => keypad.press(k);

interface Host {
  /** The pad is showing (stays true while moving between fields). */
  open: boolean;
  /** Pad height incl. the bottom inset. */
  height: number;
}
const HostContext = createContext<Host | null>(null);
/** Pad open/height for scroll views. Changes only when the pad opens or closes. */
export const useKeypadHost = () => use(HostContext);

export function KeypadHost({ children }: { children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const height = KEYPAD_ROWS_HEIGHT + insets.bottom;
  const active = useSyncExternalStore(subscribePad, activeId);
  const [open, setOpen] = useState(false);
  const shown = useSharedValue(0);

  useEffect(() => {
    if (active) {
      // Coming from a system-keyboard field (the title): Android keeps that keyboard up on a focus
      // change. Close it but keep focus on our field.
      if (KeyboardController.isVisible()) KeyboardController.dismiss({ keepFocus: true });
      setOpen(true);
      shown.value = withTiming(1, { duration: t.motion.base, easing: Easing.out(Easing.cubic) });
      return;
    }
    // Moving between fields by native focus is blur then focus: wait a beat so the pad doesn't blink.
    const id = setTimeout(() => {
      setOpen(false);
      shown.value = withTiming(0, { duration: t.motion.fast, easing: Easing.in(Easing.quad) });
    }, 60);
    return () => clearTimeout(id);
  }, [active, shown, t.motion.base, t.motion.fast]);

  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closePad();
      return true;
    });
    return () => sub.remove();
  }, [open]);

  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - shown.value) * height }] }));
  // Keep the last field's keys on screen while the pad slides away.
  const spec = keypad.activeSpec();
  const last = useRef(spec);
  if (spec) last.current = spec;
  const host = useRef<Host>({ open, height });
  if (host.current.open !== open || host.current.height !== height) host.current = { open, height };

  return (
    <HostContext value={host.current}>
      {children}
      <Animated.View
        pointerEvents={active ? 'auto' : 'none'}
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
          },
          slide,
        ]}
      >
        {last.current ? <Pad label={last.current.label} extra={last.current.extra} step={last.current.step} /> : null}
      </Animated.View>
    </HostContext>
  );
}

function closePad() {
  const id = keypad.active();
  if (id) keypad.deactivate(id);
  TextInput.State.currentlyFocusedInput()?.blur();
}

const move = (dir: 1 | -1) => {
  if (!keypad.move(dir)) KeyboardController.setFocusTo(dir === 1 ? 'next' : 'prev');
};

function Pad({ label, extra, step }: { label: string; extra: 'dot' | 'sep' | null; step: number }) {
  const t = useTheme();
  const stepText = formatStep(step);
  return (
    <View style={{ flex: 1, paddingHorizontal: GAP, gap: GAP }}>
      <View style={{ height: BAR, flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
        <BarButton glyph="chevron.down" flip label="Previous field" onPress={() => move(-1)} />
        <BarButton glyph="chevron.down" label="Next field" onPress={() => move(1)} />
        <Label tone="accent" style={{ flex: 1, marginLeft: t.space.sm }} numberOfLines={1}>
          {label}
        </Label>
        <Pressable
          accessibilityRole="button"
          onPress={closePad}
          hitSlop={8}
          style={{ paddingHorizontal: t.space.md, height: BAR, justifyContent: 'center' }}
        >
          <Label tone="accent" style={{ fontSize: 13 }}>
            Done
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
          accessibilityLabel="Next field"
          onPressIn={() => move(1)}
          style={({ pressed }) => ({ flex: 2, height: ROW, borderRadius: t.radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? t.colors.ink : t.colors.accent })}
        >
          <Display size={22} style={{ color: t.colors.onAccent }}>
            Next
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
        style={{ flex: 1, height: ROW, borderRadius: t.radius.sm, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: t.colors.surface }}
      >
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: t.colors.line }, highlight]} />
        {children ?? <Display size={small ? 20 : 30} style={{ color: t.colors.ink, fontVariant: ['tabular-nums'] }}>{label}</Display>}
      </View>
    </GestureDetector>
  );
}

function BarButton({ glyph, flip, label, onPress }: { glyph: 'chevron.down'; flip?: boolean; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={({ pressed }) => ({ width: 40, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: t.radius.sm, backgroundColor: pressed ? t.colors.surface : 'transparent' })}>
      <View style={flip ? { transform: [{ rotate: '180deg' }] } : undefined}>
        <Glyph name={glyph} size={18} color={t.colors.ink} />
      </View>
    </Pressable>
  );
}

const formatStep = (s: number) => (Number.isInteger(s) ? String(s) : s.toFixed(1));

