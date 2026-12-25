import { useState } from 'react';
import { Pressable } from 'react-native';
import { useClock } from '../lib/clock';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { useClockPopover } from './duration/ClockPopover';
import { FieldFrame, fieldTextStyle } from './FieldFrame';
import { usePlace } from './FormGroup';
import { Body } from './Text';

/**
 * A clock time (ADR 0063), the one way the app takes one: a tap opens the clock wheels on the field, so
 * it always holds a real time or none, never text. Values are "HH:MM"; it shows and picks them in the
 * phone's 12- or 24-hour clock. `optional` times can be cleared.
 */
export function TimeField({
  label,
  value,
  onChange,
  start,
  optional,
  error,
}: {
  label: string;
  /** "HH:MM", or '' for none. */
  value: string;
  onChange: (hhmm: string) => void;
  /** Where the wheels start when there is no time yet. */
  start: string;
  optional?: boolean;
  error?: string | null;
}) {
  const t = useTheme();
  const clock = useClock();
  const popover = useClockPopover();
  const [isOpen, setOpen] = useState(false);
  const grouped = usePlace() !== 'none';
  const shown = value ? clock(value) : optional ? 'None' : 'Choose';
  return (
    <FieldFrame label={label} covered={isOpen} error={error} boxRef={popover.ref}>
      <Pressable
        onPress={() =>
          void popover.open({
            value,
            start,
            onCommit: onChange,
            onOpen: () => setOpen(true),
            onClose: () => setOpen(false),
            onClear: optional ? () => onChange('') : undefined,
            clearLabel: 'No time',
          })
        }
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}`}
        accessibilityState={{ expanded: isOpen }}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}
      >
        <Body numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[fieldTextStyle(t, grouped), { flex: 1, lineHeight: 22, fontVariant: ['tabular-nums'] }, !value && { color: t.colors.inkMuted }]}>
          {shown}
        </Body>
        <Glyph name="timer" size={18} color={isOpen ? t.colors.accent : t.colors.inkMuted} />
      </Pressable>
    </FieldFrame>
  );
}
