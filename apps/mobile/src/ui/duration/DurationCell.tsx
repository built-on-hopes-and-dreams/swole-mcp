import { Pressable } from 'react-native';
import { CELL_H, EMPTY, FIXED_TEXT_MAX, WELL_H, WELL_SLOP } from '../cellSize';
import { useTheme } from '../../theme/ThemeProvider';
import { Body } from '../Text';
import { CellOutline, useCellFill } from '../cellFill';
import { useDurationPopover } from './DurationPopover';
import { formatDuration } from './format';

const MAX_SEC = 4 * 3600;

/**
 * A duration value in a set row (plank, carry, cardio), or a set's rest in a progression rule
 * (ADR 0045). Looks like the other cells; tap opens the duration wheels right on the cell
 * (DurationPopover), instead of typing "1:30" on a keyboard.
 */
export function DurationCell({
  sec,
  locked,
  placeholder = EMPTY,
  title,
  start = 60,
  maxSec = MAX_SEC,
  clearLabel,
  format = formatDuration,
  onCommit,
  well,
}: {
  sec: number | undefined;
  locked: boolean;
  placeholder?: string;
  /** Accessibility name ("Set 1 time"). */
  title: string;
  /** Where the wheels start on an empty cell. */
  start?: number;
  maxSec?: number;
  /** The popover's clear button ("Off" for a rest). */
  clearLabel?: string;
  /** How a value reads on the cell (a rest reads as its clock, "60:00"). */
  format?: (sec: number) => string;
  onCommit: (sec: number | null) => void;
  /** Sunk into a raised row, as NumberCell's. */
  well?: boolean;
}) {
  const t = useTheme();
  const picker = useDurationPopover();
  const empty = sec == null;
  const { fill, outlined } = useCellFill({ locked, sunk: well });
  return (
    <Pressable
      ref={picker.ref}
      disabled={locked}
      hitSlop={well ? WELL_SLOP : undefined}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${empty ? (clearLabel ?? 'empty') : format(sec)}`}
      onPress={() =>
        void picker.open({
          value: sec,
          fallback: start,
          maxSec,
          onCommit: (v) => onCommit(v),
          onClear: empty ? undefined : () => onCommit(null),
          clearLabel,
        })
      }
      style={({ pressed }) => ({
        flex: 1,
        height: well ? WELL_H : CELL_H,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: t.radius.field,
        backgroundColor: pressed && !locked ? t.colors.line : fill,
      })}
    >
      {outlined ? <CellOutline /> : null}
      {/* Locked (a done set) keeps full ink: it is finished, not disabled. */}
      <Body weight="700" numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ fontSize: t.type.cardValue, lineHeight: well ? 20 : 22, fontVariant: ['tabular-nums'], color: empty ? t.colors.inkMuted : t.colors.ink }}>
        {empty ? placeholder : format(sec)}
      </Body>
    </Pressable>
  );
}
