import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Pressable, TextInput, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { GestureDetector, useTapGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardController } from 'react-native-keyboard-controller';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { scheduleOnRN } from 'react-native-worklets';
import { claimTouch } from '../focus/BlurOutside';
import type { KeypadKey } from './applyKey';
import { Display, Label } from '../Text';

/**
 * The app's own number pad. Numeric fields never open the system keyboard
 * (TextInput `showSoftInputOnFocus={false}`); focusing one slides this pad up instead.
 *
 * Keys edit like a normal keyboard: they replace the field's selection (focus selects all, and the
 * user can select a part by long-press or drag) or act at the caret (`applyKey`). Each key is a
 * UI-thread tap that highlights on touch-down and hands the key to the focused field, which owns
 * its text and writes every change straight to its store, so the value on screen is always the
 * saved one. See docs/decisions/0011-keypad-fields-write-through.md (supersedes 0010).
 */
export type { KeypadKey } from './applyKey';

export interface KeypadField {
  /** Shown on the pad: "Set 2 · kg". */
  label: string;
  /** Extra key bottom-left: decimal point, part separator (5 ft 11), or none. */
  extra: 'dot' | 'sep' | null;
  /** ± step in the field's display unit (2.5 kg); 0 hides the step keys. */
  step: number;
  /** Applies one key to the field (JS thread). */
  press: (key: KeypadKey) => void;
}

const ROW = 54;
const GAP = 6;
const BAR = 44;
export const KEYPAD_ROWS_HEIGHT = BAR + ROW * 4 + GAP * 5;

/** Module-level so BlurOutside can tell a keypad field from a system-keyboard one. */
let activeField: KeypadField | null = null;
export const keypadActive = () => activeField !== null;

interface Host {
  show: (f: KeypadField) => void;
  hide: (f: KeypadField) => void;
  /** Pad height incl. the bottom inset, while open; 0 when closed. */
  open: boolean;
  height: number;
}
const HostContext = createContext<Host | null>(null);
export const useKeypadHost = () => use(HostContext);

export function KeypadHost({ children }: { children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const height = KEYPAD_ROWS_HEIGHT + insets.bottom;
  const [field, setField] = useState<KeypadField | null>(null);
  const shown = useSharedValue(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const show = useCallback(
    (f: KeypadField) => {
      clearTimeout(hideTimer.current);
      // Coming from a system-keyboard field (the title): Android keeps that keyboard up on a focus
      // change. Close it but keep focus on our field.
      if (KeyboardController.isVisible()) KeyboardController.dismiss({ keepFocus: true });
      activeField = f;
      setField(f);
      shown.value = withTiming(1, { duration: t.motion.base, easing: Easing.out(Easing.cubic) });
    },
    [shown, t.motion.base],
  );
  // Deferred: moving to the next field blurs one and focuses the other; the pad must not blink.
  const hide = useCallback(
    (f: KeypadField) => {
      clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => {
        if (activeField !== f) return;
        activeField = null;
        setField(null);
        shown.value = withTiming(0, { duration: t.motion.fast, easing: Easing.in(Easing.quad) });
      }, 60);
    },
    [shown, t.motion.fast],
  );

  useEffect(() => {
    if (!field) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      TextInput.State.currentlyFocusedInput()?.blur();
      return true;
    });
    return () => sub.remove();
  }, [field]);

  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - shown.value) * height }] }));
  const last = useRef<KeypadField | null>(null);
  if (field) last.current = field;

  return (
    <HostContext value={{ show, hide, open: field !== null, height }}>
      {children}
      <Animated.View
        pointerEvents={field ? 'auto' : 'none'}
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
        {last.current ? <Pad field={last.current} /> : null}
      </Animated.View>
    </HostContext>
  );
}

function Pad({ field: f }: { field: KeypadField }) {
  const t = useTheme();
  const stepText = formatStep(f.step);
  return (
    <View style={{ flex: 1, paddingHorizontal: GAP, gap: GAP }}>
      <View style={{ height: BAR, flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
        <BarButton glyph="chevron.down" flip label="Previous field" onPress={() => KeyboardController.setFocusTo('prev')} />
        <BarButton glyph="chevron.down" label="Next field" onPress={() => KeyboardController.setFocusTo('next')} />
        <Label tone="accent" style={{ flex: 1, marginLeft: t.space.sm }} numberOfLines={1}>
          {f.label}
        </Label>
        <Pressable
          accessibilityRole="button"
          onPress={() => TextInput.State.currentlyFocusedInput()?.blur()}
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
            <Key key={d} field={f} k={d as KeypadKey} label={d} />
          ))}
          {i === 0 ? (
            <Key field={f} k="back" hold="clear" accessibilityLabel="Delete">
              <Glyph name="arrow.back" size={22} color={t.colors.ink} />
            </Key>
          ) : f.step > 0 ? (
            <Key field={f} k={i === 1 ? 'down' : 'up'} small label={`${i === 1 ? '−' : '+'}${stepText}`} accessibilityLabel={`${i === 1 ? 'Minus' : 'Plus'} ${stepText}`} />
          ) : (
            <View style={{ flex: 1 }} />
          )}
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: GAP }}>
        {f.extra ? <Key field={f} k={f.extra} label={f.extra === 'dot' ? '.' : '␣'} accessibilityLabel={f.extra === 'dot' ? 'Decimal point' : 'Next part'} /> : <View style={{ flex: 1 }} />}
        <Key field={f} k="0" label="0" />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next field"
          onPressIn={() => KeyboardController.setFocusTo('next')}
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

/** One key: a UI-thread tap. Touch-down sends the key to the field; `hold` fires after 500 ms held down. */
function Key({
  field: f,
  k,
  hold,
  label,
  children,
  small,
  accessibilityLabel,
}: {
  field: KeypadField;
  k: KeypadKey;
  hold?: KeypadKey;
  label?: string;
  children?: ReactNode;
  small?: boolean;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const down = useSharedValue(0);
  const held = useSharedValue(0);
  const { press } = f;
  const tap = useTapGesture({
    maxDuration: 100_000, // a long hold is still this key (and may trigger `hold`)
    maxDistance: 40,
    onBegin: () => {
      'worklet';
      scheduleOnRN(press, k);
      down.value = 1;
      if (hold) {
        held.value = 0;
        held.value = withDelay(500, withTiming(1, { duration: 0 }, (finished) => {
          if (finished) scheduleOnRN(press, hold);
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
        onAccessibilityAction={() => press(k)}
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

