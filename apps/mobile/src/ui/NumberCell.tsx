import { useEffect, useId, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ComponentRef } from 'react';
import { Pressable, TextInput } from 'react-native';
import { UNITS, formatSI, joinToSI, splitSI, type UnitId } from '@swole/shared';
import { useTheme } from '../theme/ThemeProvider';
import { DurationCell } from './duration/DurationCell';
import { keypad, type FieldSnapshot, type FieldSpec } from './keypad/controller';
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
 * One editable value in a set row. Durations (clock) open the duration wheels (DurationCell) and
 * commit when the wheels close; everything else is typed on the app's keypad (ui/keypad; never the
 * system keyboard). Locked = done set.
 */
export function NumberCell({
  si,
  unit,
  locked,
  placeholder,
  onType,
  onCommit,
  label,
  group,
  order,
  hidden,
}: {
  si: number | undefined;
  unit: UnitId | null;
  locked: boolean;
  placeholder?: string;
  /** Every keystroke, cheaply (a buffered store write that renders nothing). Defaults to onCommit. */
  onType?: (si: number | null) => void;
  /** The final value: wheels closed, or the typed field blurred/unmounted after a change. */
  onCommit: (si: number | null) => void;
  label: string;
  /** Spotlight group (the set row): while this cell is active, <Dimmed owner={group}> stays lit. */
  group?: string;
  /** Keypad next/previous order (lower first). */
  order?: number;
  /** Not reachable now (its card is collapsed): skipped by next/previous; closes if active. */
  hidden?: boolean;
}) {
  if (unit === 'clock') return <DurationCell sec={si} locked={locked} placeholder={placeholder} title={label} onCommit={onCommit} />;
  return (
    <TypedCell si={si} unit={unit} locked={locked} placeholder={placeholder} onType={onType ?? onCommit} onCommit={onCommit} label={label} group={group} order={order} hidden={hidden} />
  );
}

/** ± step on the pad, in the field's display unit. */
const stepFor = (unit: UnitId | null) => (unit == null ? 1 : unit === 'kg' ? 2.5 : unit === 'lb' ? 5 : UNITS[unit].parts ? 0 : 1);

/**
 * Typed value on the app keypad, edited like a normal keyboard (select all or part, type over it).
 *
 * The keypad controller (ADR 0014, 0015) holds this field's text and selection and decides which
 * field is active, when it ends (tap outside, pad closed, set ticked, card collapsed, cell gone)
 * and what the pad and spotlight show; this component only reports what happened and shows its
 * snapshot. A key re-renders this cell and nothing else.
 * Tapping the cell activates it synchronously, before native focus moves, so the next key always
 * lands here. Each edit goes to `onType` (the store's typing buffer, ADR 0013: renders nothing);
 * when the pad closes or the cell goes away after an edit, `onCommit` saves it so totals update.
 *
 * Touch: until active the input takes no touches (`pointerEvents="none"`); the cell is a
 * Pressable. An Android EditText under the finger blocks the parent ScrollView and cancels
 * gesture-handler gestures (row swipe) from touch-down, so a scroll or swipe that starts on a cell
 * would be lost. `multiline` keeps even the active cell from holding the scroll: a centred
 * single-line EditText always reports horizontal scroll range.
 */
function TypedCell({
  si,
  unit,
  locked,
  placeholder,
  onType,
  onCommit,
  label,
  group,
  order,
  hidden,
}: {
  si: number | undefined;
  unit: UnitId | null;
  locked: boolean;
  placeholder?: string;
  onType: (si: number | null) => void;
  onCommit: (si: number | null) => void;
  label: string;
  group?: string;
  order?: number;
  hidden?: boolean;
}) {
  const t = useTheme();
  const id = useId();
  const reveal = useRevealAbovePad();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const saved = cellText(si, unit);
  const compound = unit != null && !!UNITS[unit].parts;

  const spec: FieldSpec = {
    label,
    extra: compound ? 'sep' : unit != null ? 'dot' : null,
    step: stepFor(unit),
    order,
    locked,
    hidden,
    group,
    measure: (cb) => input.current?.measureInWindow(cb),
    onType: (text) => onType(parseCell(text, unit)),
    onLeave: (text, closing) => {
      if (closing) onCommit(parseCell(text, unit));
    },
  };
  const specRef = useRef(spec);
  specRef.current = spec;
  useLayoutEffect(() => keypad.register(id, specRef.current, saved), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => keypad.update(id, spec));
  // The stored value changed outside the keypad (unit switch, set copied, done/undone).
  useEffect(() => keypad.reset(id, saved), [id, saved]);

  const fallback = useMemo<FieldSnapshot>(() => ({ text: saved, selection: { start: saved.length, end: saved.length }, active: false }), [saved]);
  const snap = useSyncExternalStore(
    (fn) => keypad.subscribeField(id, fn),
    () => keypad.snapshot(id) ?? fallback,
  );
  const active = snap.active;

  // Native focus and scroll follow the controller. Idempotent: whichever cell's effect runs first,
  // the result is the same. The spotlight and the pad read the controller directly (FocusDim, Keypad).
  useEffect(() => {
    const el = input.current;
    if (active) {
      if (el && !el.isFocused()) el.focus();
      reveal?.show(el);
    } else if (el?.isFocused()) el.blur();
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  // Typing into a field the user scrolled away brings it back into view.
  useEffect(() => {
    if (active) reveal?.follow(input.current);
  }, [snap.text]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Pressable
      onPress={() => {
        keypad.activate(id);
        input.current?.focus();
      }}
      disabled={locked || hidden || active}
      accessible={false}
      style={{ flex: 1 }}
    >
      <TextInput
        ref={input}
        pointerEvents={active ? 'auto' : 'none'}
        value={snap.text}
        selection={snap.selection}
        onSelectionChange={(e) => keypad.nativeSelection(id, e.nativeEvent.selection)}
        // Hardware keyboard, paste, cut from the selection menu.
        onChangeText={(raw) => keypad.nativeText(id, raw)}
        // Our keypad, never the system keyboard. A hardware keyboard still types.
        showSoftInputOnFocus={false}
        multiline
        numberOfLines={1}
        scrollEnabled={false}
        submitBehavior="blurAndSubmit"
        // Prev/next by native focus, hardware Tab. A no-op when the tap already activated it.
        onFocus={() => keypad.activate(id)}
        onBlur={() => keypad.deactivate(id)}
        editable={!locked}
        placeholder={placeholder}
        placeholderTextColor={t.colors.inkMuted}
        selectionColor={t.colors.accent}
        cursorColor={t.colors.accent}
        accessibilityLabel={label}
        style={{
          flex: 1,
          height: 44,
          textAlign: 'center',
          textAlignVertical: 'center',
          fontFamily: t.fonts.body,
          fontWeight: '700',
          fontSize: 18,
          color: locked ? t.colors.inkMuted : t.colors.ink,
          backgroundColor: locked ? 'transparent' : t.colors.surface,
          borderRadius: t.radius.sm,
          borderWidth: 1.5,
          borderColor: active ? t.colors.accent : 'transparent',
          paddingVertical: 0,
        }}
      />
    </Pressable>
  );
}
