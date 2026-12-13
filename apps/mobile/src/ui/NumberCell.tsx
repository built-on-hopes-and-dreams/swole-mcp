import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { TextInput } from 'react-native';
import Animated, { useAnimatedProps, useSharedValue } from 'react-native-reanimated';
import { UNITS, formatSI, joinToSI, splitSI, type UnitId } from '@swole/shared';
import { useTheme } from '../theme/ThemeProvider';
import { DurationCell } from './duration/DurationCell';
import { useFocusDim } from './focus/FocusDim';
import { useKeypadHost, type KeypadField } from './keypad/Keypad';
import { useRevealAbovePad } from './keypad/KeypadScrollView';

/** SI → what the cell shows: plain number (unit lives in the column header), or m:ss for clock. */
export function cellText(si: number | undefined, unit: UnitId | null): string {
  if (si == null) return '';
  if (unit == null) return String(Math.round(si));
  if (unit === 'clock') return formatSI('clock', si);
  const parts = splitSI(unit, si);
  return UNITS[unit].parts ? parts.join(' ') : String(parts[0]);
}

/** Typed text → SI. Compound units accept "1:30" or "1 30" (parts right-aligned). null = empty/invalid. */
export function parseCell(text: string, unit: UnitId | null): number | null {
  const clean = text.trim().replace(',', '.');
  if (!clean) return null;
  const nums = clean.split(/[:\s]+/).map(Number);
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (unit == null) return Math.round(nums[0]!);
  const parts = UNITS[unit].parts;
  if (!parts) return joinToSI(unit, [nums[0]!]);
  const padded = [...Array(Math.max(0, parts.length - nums.length)).fill(0), ...nums].slice(-parts.length);
  return joinToSI(unit, padded);
}

/**
 * One editable value in a set row. Durations (clock) open the duration wheels (DurationCell);
 * everything else is typed on the app's keypad (ui/keypad; never the system keyboard). Edits stay
 * local while typing and commit on blur, so the workout store (and its disk write) isn't hit per
 * key. Locked = done set.
 */
export function NumberCell({
  si,
  unit,
  locked,
  placeholder,
  onCommit,
  label,
  focusKey,
}: {
  si: number | undefined;
  unit: UnitId | null;
  locked: boolean;
  placeholder?: string;
  onCommit: (si: number | null) => void;
  label: string;
  /** Inside a FocusDimProvider: focusing this cell dims everything not owned by this key. */
  focusKey?: string;
}) {
  if (unit === 'clock') return <DurationCell sec={si} locked={locked} placeholder={placeholder} title={label} onCommit={onCommit} />;
  return <TypedCell si={si} unit={unit} locked={locked} placeholder={placeholder} onCommit={onCommit} label={label} focusKey={focusKey} />;
}

/** ± step on the pad, in the field's display unit. */
const stepFor = (unit: UnitId | null) => (unit == null ? 1 : unit === 'kg' ? 2.5 : unit === 'lb' ? 5 : UNITS[unit].parts ? 0 : 1);

const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

/**
 * Typed value on the app keypad. The text lives in a shared value the keypad edits on the UI
 * thread and the input shows via animated props, so typing never re-renders React. Committed
 * to the store once, on blur.
 */
function TypedCell({
  si,
  unit,
  locked,
  placeholder,
  onCommit,
  label,
  focusKey,
}: {
  si: number | undefined;
  unit: UnitId | null;
  locked: boolean;
  placeholder?: string;
  onCommit: (si: number | null) => void;
  label: string;
  focusKey?: string;
}) {
  const t = useTheme();
  const dim = useFocusDim(focusKey);
  const pad = useKeypadHost();
  const reveal = useRevealAbovePad();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const saved = cellText(si, unit);
  const text = useSharedValue(saved);
  const fresh = useSharedValue(true);
  const compound = unit != null && !!UNITS[unit].parts;
  // The stored value changed (commit, unit switch, undo): show it, unless the user is typing.
  useEffect(() => {
    if (!focused) text.value = saved;
  }, [saved, focused, text]);
  const animatedProps = useAnimatedProps(() => ({ text: text.value }) as object);

  const field = useMemo<KeypadField>(
    () => ({ label, extra: compound ? 'sep' : unit != null ? 'dot' : null, step: stepFor(unit), text, fresh }),
    [label, compound, unit, text, fresh],
  );
  // A field removed while focused (set deleted, card collapsed) must not leave the pad behind.
  const mounted = useRef({ pad, field });
  mounted.current = { pad, field };
  useEffect(() => () => mounted.current.pad?.hide(mounted.current.field), []);

  return (
    <AnimatedTextInput
      ref={input}
      animatedProps={animatedProps}
      defaultValue={saved}
      // Our keypad, never the system keyboard. A hardware keyboard still types.
      showSoftInputOnFocus={false}
      caretHidden
      contextMenuHidden
      onChangeText={(v) => {
        text.value = v;
      }}
      onFocus={() => {
        setFocused(true);
        fresh.value = true;
        dim.onFocus?.();
        pad?.show(field);
        reveal?.(input.current);
      }}
      onBlur={() => {
        setFocused(false);
        dim.onBlur?.();
        pad?.hide(field);
        if (text.value !== saved) onCommit(parseCell(text.value, unit));
      }}
      editable={!locked}
      placeholder={placeholder}
      placeholderTextColor={t.colors.inkMuted}
      accessibilityLabel={label}
      style={{
        flex: 1,
        height: 44,
        textAlign: 'center',
        fontFamily: t.fonts.body,
        fontWeight: '700',
        fontSize: 18,
        color: locked ? t.colors.inkMuted : t.colors.ink,
        backgroundColor: locked ? 'transparent' : t.colors.surface,
        borderRadius: t.radius.sm,
        borderWidth: 1.5,
        borderColor: focused ? t.colors.accent : 'transparent',
        paddingVertical: 0,
      }}
    />
  );
}
