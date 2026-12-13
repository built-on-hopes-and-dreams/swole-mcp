import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Pressable, TextInput, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, useTapGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardController } from 'react-native-keyboard-controller';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { claimTouch } from '../focus/BlurOutside';
import { Display, Label } from '../Text';

/**
 * The app's own number pad. Numeric fields never open the system keyboard
 * (TextInput `showSoftInputOnFocus={false}`); focusing one slides this pad up instead.
 *
 * Fast by design: keys never touch the JS thread. Each key is a UI-thread tap gesture that, on
 * touch-down, edits the focused field's text shared value (`applyKey`, a worklet); the field shows
 * it through animated props. No React render per key. The pad itself re-renders only when the
 * focused field changes.
 * See docs/decisions/0010-custom-keypad.md.
 */
export type KeypadKey = `${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}` | 'dot' | 'sep' | 'back' | 'clear' | 'up' | 'down';

export interface KeypadField {
  /** Shown on the pad: "Set 2 · kg". */
  label: string;
  /** Extra key bottom-left: decimal point, part separator (5 ft 11), or none. */
  extra: 'dot' | 'sep' | null;
  /** ± step in the field's display unit (2.5 kg); 0 hides the step keys. */
  step: number;
  /** The field's text, edited on the UI thread. */
  text: SharedValue<string>;
  /** True until the first key after focus: that key replaces the value. */
  fresh: SharedValue<boolean>;
}

/** The field text after one key (worklet: runs on the UI thread inside the key gesture). */
export function applyKey(text: string, key: KeypadKey, fresh: boolean, step: number, decimal: boolean): string {
  'worklet';
  const base = fresh ? '' : text;
  switch (key) {
    case 'back':
      return base.slice(0, -1);
    case 'clear':
      return '';
    case 'dot':
      return !decimal || base.includes('.') ? base : (base || '0') + '.';
    case 'sep':
      return base && !base.endsWith(' ') ? base + ' ' : base;
    case 'up':
    case 'down': {
      const n = Number(text.replace(',', '.')) || 0;
      const next = Math.max(0, Math.round((n + (key === 'up' ? step : -step)) * 100) / 100);
      return String(next);
    }
    default: {
      const next = base === '0' ? key : base + key;
      return next.length > 7 ? base : next;
    }
  }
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

/** One key: a UI-thread tap. Touch-down edits the field; `hold` fires after 500 ms held down. */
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
  const { text, fresh, step } = f;
  const decimal = f.extra === 'dot';
  const press = (key: KeypadKey) => {
    'worklet';
    text.value = applyKey(text.value, key, fresh.value, step, decimal);
    fresh.value = false;
  };
  const tap = useTapGesture({
    maxDuration: 100_000, // a long hold is still this key (and may trigger `hold`)
    maxDistance: 40,
    onBegin: () => {
      'worklet';
      press(k);
      down.value = 1;
      if (hold) {
        held.value = 0;
        held.value = withDelay(500, withTiming(1, { duration: 0 }, (finished) => {
          if (finished) press(hold);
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
        onAccessibilityAction={() => {
          text.value = applyKey(text.value, k, fresh.value, step, decimal);
          fresh.value = false;
        }}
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

