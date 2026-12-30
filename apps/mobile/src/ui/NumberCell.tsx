import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { CELL_H, EMPTY, FIXED_TEXT_MAX, WELL_H, WELL_SLOP, cellFontSize } from './cellSize';
import { Pressable, TextInput, View, processColor, useWindowDimensions } from 'react-native';
import { UNITS, formatSI, joinToSI, splitSI, type UnitId } from '@swole/shared';
import { useTheme } from '../theme/ThemeProvider';
import { CellOutline, useCellFill } from './cellFill';
import { DurationCell } from './duration/DurationCell';
import { KeypadFieldView, type Extra, type KeypadFieldHandle } from '../../modules/keypad-field';
import { keypad } from './keypad/keypadState';
import { claimTouch } from './focus/BlurOutside';
import { useRevealAbovePad } from './keypad/KeypadScrollView';

/** SI → what the cell shows: plain number (unit lives in the column header), or m:ss for clock. */
export function cellText(si: number | undefined, unit: UnitId | null, fraction = false): string {
  if (si == null) return '';
  if (unit == null) return String(fraction ? Math.round(si * 100) / 100 : Math.round(si));
  if (unit === 'clock') return formatSI('clock', si);
  const parts = splitSI(unit, si, true);
  return UNITS[unit].parts ? parts.join(' ') : String(parts[0]);
}

/** Typed text → SI. Compound units accept "1:30" or "1 30" (parts right-aligned). null = empty/invalid. */
export function parseCell(text: string, unit: UnitId | null, fraction = false): number | null {
  const clean = text.trim().replace(',', '.');
  if (!clean) return null;
  const nums = clean.split(/[:\s]+/).map(Number);
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (unit == null) return fraction ? nums[0]! : Math.round(nums[0]!);
  const parts = UNITS[unit].parts;
  if (!parts) return joinToSI(unit, [nums[0]!]);
  const padded = [...Array(Math.max(0, parts.length - nums.length)).fill(0), ...nums].slice(-parts.length);
  return joinToSI(unit, padded);
}

/**
 * One editable value in a set row. Durations (clock) open the duration wheels (DurationCell) and
 * commit when the wheels close; everything else is typed on the app's keypad (ui/keypad; never the
 * system keyboard). Empty, it says Add, quietly, so it reads as a place for a number (ADR 0091). Locked = done set.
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
  well,
  fraction,
}: {
  si: number | undefined;
  unit: UnitId | null;
  locked: boolean;
  placeholder?: string;
  /** A count that takes a fraction (1.5 katori), with no unit. */
  fraction?: boolean;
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
  /** In a raised row: the cell is sunk into it instead of standing on the page, slimmer than its touch. */
  well?: boolean;
}) {
  if (unit === 'clock') return <DurationCell well={well} sec={si} locked={locked} placeholder={placeholder} title={label} onCommit={onCommit} />;
  return (
    <TypedCell si={si} unit={unit} fraction={!!fraction} locked={locked} placeholder={placeholder ?? EMPTY} onType={onType ?? onCommit} onCommit={onCommit} label={label} group={group} order={order} hidden={hidden} well={well} />
  );
}

/** ± step on the pad, in the field's display unit. */
const stepFor = (unit: UnitId | null) => (unit == null ? 1 : unit === 'kg' ? 2.5 : unit === 'lb' ? 5 : UNITS[unit].parts ? 0 : 1);

const color = (c: string) => processColor(c) as number;

/**
 * Typed value on the app keypad: a native Android field (modules/keypad-field, ADR 0016).
 *
 * Android owns everything the user sees while editing: a tap focuses the field on the touch
 * itself, the highlight is the focused state of its background (same frame), select-all on focus,
 * long-press and handles select a part, and keys edit the focused field at its selection. A
 * scroll or row swipe that starts on the field is a scroll or swipe, not a tap.
 *
 * This component only listens. Each edit goes to `onType` (the store's typing buffer, ADR 0013:
 * renders nothing); when the pad closes or the field goes away after an edit, `onCommit` saves it.
 * Native focus changes go to the keypad registry, which draws the pad and the spotlight.
 */
function TypedCell({
  si,
  unit,
  fraction,
  locked,
  placeholder,
  onType,
  onCommit,
  label,
  group,
  order,
  hidden,
  well,
}: {
  si: number | undefined;
  unit: UnitId | null;
  fraction: boolean;
  locked: boolean;
  placeholder?: string;
  onType: (si: number | null) => void;
  onCommit: (si: number | null) => void;
  label: string;
  group?: string;
  order?: number;
  hidden?: boolean;
  well?: boolean;
}) {
  const t = useTheme();
  const height = well ? WELL_H : CELL_H;
  const { fill, outlined } = useCellFill({ locked, sunk: well });
  const { fontScale } = useWindowDimensions();
  const id = useId();
  const reveal = useRevealAbovePad();
  const box = useRef<ComponentRef<typeof View>>(null);
  const field = useRef<KeypadFieldHandle>(null);
  const saved = cellText(si, unit, fraction);
  const extra: Extra = unit != null && UNITS[unit].parts ? 'sep' : unit != null || fraction ? 'dot' : null;
  const step = stepFor(unit);

  // What was typed since the last save. Refs: a key renders nothing.
  const edit = useRef({ text: saved, dirty: false });
  const latest = useRef({ unit, fraction, onType, onCommit });
  latest.current = { unit, fraction, onType, onCommit };
  const commit = () => {
    const e = edit.current;
    if (!e.dirty) return;
    e.dirty = false;
    latest.current.onCommit(parseCell(e.text, latest.current.unit, latest.current.fraction));
  };
  // The system keyboard's field (no native keypad field) shows `shown`: it takes the saved value only
  // while not focused, so a value that lands mid-typing (sent after a pause) never remounts the field
  // and takes its focus and keyboard away.
  const [shown, setShown] = useState(saved);
  const systemFocused = useRef(false);
  const latestSaved = useRef(saved);
  latestSaved.current = saved;
  // The stored value changed outside the keypad (unit switch, set copied, done/undone).
  useEffect(() => {
    if (!edit.current.dirty) edit.current.text = saved;
    if (!KeypadFieldView && !systemFocused.current) setShown(saved);
  }, [saved]);

  useLayoutEffect(() =>
    keypad.register(id, {
      label,
      extra,
      step,
      order,
      group,
      reachable: !locked && !hidden,
      focus: () => void field.current?.focus(),
      blur: () => void field.current?.blur(),
    }),
  );
  // Gone while typed in (set deleted, workout finished): save, and let the pad go.
  useLayoutEffect(
    () => () => {
      keypad.unregister(id);
      commit();
    },
    [id], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!KeypadFieldView) {
    // iOS (no native field yet): a system number keyboard, saved on blur. The only path there.
    return (
      <TextInput
        key={shown}
        defaultValue={shown}
        onChangeText={(text) => {
          edit.current = { text, dirty: true };
          onType(parseCell(text, unit, fraction));
        }}
        onFocus={() => {
          systemFocused.current = true;
        }}
        onBlur={() => {
          systemFocused.current = false;
          const typed = edit.current.dirty ? edit.current.text : null;
          commit();
          // Typed: keep showing it (its save follows); nothing typed: what was saved meanwhile.
          setShown(typed ?? latestSaved.current);
        }}
        keyboardType={extra === 'sep' ? 'numbers-and-punctuation' : extra === 'dot' ? 'decimal-pad' : 'number-pad'}
        editable={!locked && !hidden}
        placeholder={placeholder}
        placeholderTextColor={t.colors.inkMuted}
        selectTextOnFocus
        maxFontSizeMultiplier={FIXED_TEXT_MAX}
        accessibilityLabel={label}
        style={{ flex: 1, height, textAlign: 'center', fontFamily: t.fonts.body, fontWeight: '700', fontSize: 18, color: t.colors.ink, backgroundColor: fill, borderRadius: t.radius.field, borderWidth: outlined ? t.effects.hairline : 0, borderColor: t.colors.line }}
      />
    );
  }

  return (
    <View ref={box} collapsable={false} style={{ flex: 1 }}>
      {outlined ? <CellOutline /> : null}
      {/* A well is slimmer than a finger, and Android only gives the field the touches on it: this takes those around it. */}
      {well && !locked && !hidden ? (
        <Pressable
          accessible={false}
          focusable={false}
          importantForAccessibility="no"
          onTouchStart={claimTouch}
          onPress={() => void field.current?.focus()}
          style={{ position: 'absolute', top: -WELL_SLOP.top, bottom: -WELL_SLOP.bottom, left: -WELL_SLOP.left, right: -WELL_SLOP.right }}
        />
      ) : null}
      <KeypadFieldView
        ref={field}
        value={saved}
        placeholder={placeholder}
        label={label}
        extra={extra}
        step={step}
        locked={locked}
        disabled={!!hidden}
        // A done set is locked, not disabled: its values stay full ink, only the cell's fill goes.
        textColor={color(t.colors.ink)}
        placeholderColor={color(t.colors.inkMuted)}
        fillColor={color(fill)}
        accentColor={color(t.colors.accent)}
        radius={t.radius.field}
        borderWidth={t.effects.stroke}
        fontFamily={t.fonts.body}
        fontWeight={700}
        fontSize={cellFontSize(18, fontScale)}
        onChangeText={(e) => {
          edit.current = { text: e.nativeEvent.text, dirty: true };
          latest.current.onType(parseCell(e.nativeEvent.text, latest.current.unit, latest.current.fraction));
          // Typing into a field the user scrolled away brings it back into view.
          reveal?.follow(box.current);
        }}
        onFocusChange={(e) => {
          if (e.nativeEvent.focused) {
            keypad.focused(id);
            reveal?.show(box.current);
          } else keypad.blurred(id, commit);
        }}
        style={{ flex: 1, height }}
      />
    </View>
  );
}
