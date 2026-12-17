import { Pressable } from 'react-native';
import { CELL_H } from '../cellSize';
import { useTheme } from '../../theme/ThemeProvider';
import { Body } from '../Text';
import { useDurationPopover } from './DurationPopover';
import { formatDuration } from './format';

const MAX_SEC = 4 * 3600;

/**
 * A duration value in a set row (plank, carry, cardio). Looks like the other cells; tap opens the
 * duration wheels right on the cell (DurationPopover), instead of typing "1:30" on a keyboard.
 */
export function DurationCell({
  sec,
  locked,
  placeholder = '–',
  title,
  onCommit,
}: {
  sec: number | undefined;
  locked: boolean;
  placeholder?: string;
  /** Accessibility name ("Set 1 time"). */
  title: string;
  onCommit: (sec: number | null) => void;
}) {
  const t = useTheme();
  const picker = useDurationPopover();
  const empty = sec == null;
  return (
    <Pressable
      ref={picker.ref}
      disabled={locked}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${empty ? 'empty' : formatDuration(sec)}`}
      onPress={() =>
        picker.open({
          value: sec,
          fallback: 60,
          maxSec: MAX_SEC,
          onCommit: (v) => onCommit(v),
          onClear: empty ? undefined : () => onCommit(null),
        })
      }
      style={({ pressed }) => ({
        flex: 1,
        height: CELL_H,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: t.radius.sm,
        backgroundColor: locked ? 'transparent' : pressed ? t.colors.line : t.colors.raised,
      })}
    >
      {/* Locked (a done set) keeps full ink: it is finished, not disabled. */}
      <Body weight="700" style={{ fontSize: 18, fontVariant: ['tabular-nums'], color: empty ? t.colors.inkMuted : t.colors.ink }}>
        {empty ? placeholder : formatDuration(sec)}
      </Body>
    </Pressable>
  );
}
