import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, TextInput } from 'react-native';
import { UNITS, formatSI, joinToSI, splitSI, type UnitId } from '@swole/shared';
import { useTheme } from '../theme/ThemeProvider';
import { DurationCell } from './duration/DurationCell';
import { useFocusDim } from './focus/FocusDim';
import { useKeypadHost, type KeypadField } from './keypad/Keypad';
import { applyKey, sanitizeCell, type Edit } from './keypad/applyKey';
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
  focusKey,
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
  /** Inside a FocusDimProvider: focusing this cell dims everything not owned by this key. */
  focusKey?: string;
}) {
  if (unit === 'clock') return <DurationCell sec={si} locked={locked} placeholder={placeholder} title={label} onCommit={onCommit} />;
  return (
    <TypedCell si={si} unit={unit} locked={locked} placeholder={placeholder} onType={onType ?? onCommit} onCommit={onCommit} label={label} focusKey={focusKey} />
  );
}

/** ± step on the pad, in the field's display unit. */
const stepFor = (unit: UnitId | null) => (unit == null ? 1 : unit === 'kg' ? 2.5 : unit === 'lb' ? 5 : UNITS[unit].parts ? 0 : 1);

/**
 * Typed value on the app keypad, edited like a normal keyboard (select all or part, type over it).
 *
 * Keys are instant: only this cell re-renders per key. Each key also goes to `onType` (the store's
 * typing buffer, ADR 0013), which every other store action applies first, so ticking the set,
 * opening a sheet or leaving the screen always sees the value typed. Blur/unmount after a change
 * calls `onCommit` so totals update at once.
 *
 * Touch: until focused the input takes no touches (`pointerEvents="none"`); the cell is a
 * Pressable that focuses it. An Android EditText under the finger blocks the parent ScrollView and
 * cancels gesture-handler gestures (row swipe) from touch-down, so a scroll or swipe that starts
 * on a cell would be lost. `multiline` keeps even the focused cell from holding the scroll:
 * a centred single-line EditText always reports horizontal scroll range.
 */
function TypedCell({
  si,
  unit,
  locked,
  placeholder,
  onType,
  onCommit,
  label,
  focusKey,
}: {
  si: number | undefined;
  unit: UnitId | null;
  locked: boolean;
  placeholder?: string;
  onType: (si: number | null) => void;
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
  const [edit, setEdit] = useState<Edit>(() => ({ text: saved, selection: { start: saved.length, end: saved.length } }));
  const compound = unit != null && !!UNITS[unit].parts;
  const extra = compound ? 'sep' : unit != null ? 'dot' : null;
  // The stored value changed (unit switch, set copied, done/undone): show it, unless the user is typing.
  useEffect(() => {
    if (!focused) setEdit({ text: saved, selection: { start: saved.length, end: saved.length } });
  }, [saved, focused]);

  // Keys arrive from the pad between renders: read the latest state, not a closure's.
  const latest = useRef({ edit, unit, locked, onType, onCommit, extra });
  latest.current = { edit, unit, locked, onType, onCommit, extra };
  // Typed since focus and not yet committed.
  const dirty = useRef(false);
  const apply = useCallback((next: Edit) => {
    const l = latest.current;
    if (l.locked) return;
    latest.current = { ...l, edit: next };
    setEdit(next);
    if (next.text !== l.edit.text) {
      dirty.current = true;
      l.onType(parseCell(next.text, l.unit));
    }
  }, []);
  const commit = useCallback(() => {
    if (!dirty.current) return;
    dirty.current = false;
    const l = latest.current;
    l.onCommit(parseCell(l.edit.text, l.unit));
  }, []);
  const step = stepFor(unit);
  const field = useMemo<KeypadField>(
    () => ({
      label,
      extra,
      step,
      press: (k) => {
        const l = latest.current;
        apply(applyKey(l.edit.text, l.edit.selection, k, step, l.extra === 'dot'));
      },
    }),
    [label, extra, step, apply],
  );
  // A field removed while focused (set deleted, card collapsed) must not leave the pad behind.
  const mounted = useRef({ pad, field });
  mounted.current = { pad, field };
  useEffect(
    () => () => {
      mounted.current.pad?.hide(mounted.current.field);
      commit();
    },
    [commit],
  );

  return (
    <Pressable
      onPress={() => input.current?.focus()}
      disabled={locked || focused}
      accessible={false}
      style={{ flex: 1 }}
    >
      <TextInput
        ref={input}
        pointerEvents={focused ? 'auto' : 'none'}
        value={edit.text}
        selection={edit.selection}
        onSelectionChange={(e) => {
          const s = e.nativeEvent.selection;
          if (s.start !== latest.current.edit.selection.start || s.end !== latest.current.edit.selection.end) {
            const next = { text: latest.current.edit.text, selection: s };
            latest.current = { ...latest.current, edit: next };
            setEdit(next);
          }
        }}
        // Hardware keyboard, paste, cut from the selection menu.
        onChangeText={(raw) => {
          const text = sanitizeCell(raw, extra);
          const caret = Math.min(text.length, latest.current.edit.selection.end + (text.length - latest.current.edit.text.length));
          apply({ text, selection: { start: Math.max(0, caret), end: Math.max(0, caret) } });
        }}
        // Our keypad, never the system keyboard. A hardware keyboard still types.
        showSoftInputOnFocus={false}
        // Focus selects the whole value, so the first key replaces it; tap or drag to edit a part.
        selectTextOnFocus
        multiline
        numberOfLines={1}
        scrollEnabled={false}
        submitBehavior="blurAndSubmit"
        onFocus={() => {
          setFocused(true);
          dim.onFocus?.();
          pad?.show(field);
          reveal?.(input.current);
        }}
        onBlur={() => {
          commit();
          setFocused(false);
          dim.onBlur?.();
          pad?.hide(field);
        }}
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
          borderColor: focused ? t.colors.accent : 'transparent',
          paddingVertical: 0,
        }}
      />
    </Pressable>
  );
}
