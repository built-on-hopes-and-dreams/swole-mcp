import { useState } from 'react';
import { Pressable } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { useDurationPopover } from './duration/DurationPopover';
import { formatDuration } from './duration/format';
import { FieldFrame, fieldTextStyle } from './FieldFrame';
import { Body } from './Text';

/**
 * A length of time in a form (ADR 0063): a tap opens the wheels on the field, so it always holds a real
 * length or none, never text. `none` names the empty state and makes it clearable ("No goal").
 */
export function DurationField({
  label,
  value,
  onChange,
  start,
  maxSec,
  none,
  error,
  hint,
  about,
}: {
  label: string;
  value: number | null;
  onChange: (sec: number | null) => void;
  /** Where the wheels start when there is none yet. */
  start: number;
  maxSec: number;
  none?: string;
  error?: string | null;
  hint?: string;
  about?: string;
}) {
  const t = useTheme();
  const popover = useDurationPopover();
  const [isOpen, setOpen] = useState(false);
  const shown = value === null ? (none ?? 'Choose') : formatDuration(value);
  return (
    <FieldFrame label={label} about={about} active={isOpen} error={error} hint={hint} boxRef={popover.ref}>
      <Pressable
        onPress={() => {
          setOpen(true);
          void popover.open({
            value: value ?? undefined,
            fallback: start,
            maxSec,
            onCommit: (sec) => onChange(sec > 0 ? sec : null),
            onClose: () => setOpen(false),
            onClear: none && value !== null ? () => onChange(null) : undefined,
            clearLabel: none,
          });
        }}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}`}
        accessibilityState={{ expanded: isOpen }}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}
      >
        <Body numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[fieldTextStyle(t), { flex: 1, lineHeight: 26, fontVariant: ['tabular-nums'] }, value === null && { color: t.colors.inkMuted }]}>
          {shown}
        </Body>
        <Glyph name="chevron.down" size={18} color={isOpen ? t.colors.accent : t.colors.inkMuted} />
      </Pressable>
    </FieldFrame>
  );
}
