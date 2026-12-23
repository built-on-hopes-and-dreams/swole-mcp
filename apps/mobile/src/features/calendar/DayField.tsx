import { Pressable, View } from 'react-native';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { useDialog } from '../../ui/dialog/DialogHost';
import { FieldFrame, fieldTextStyle } from '../../ui/FieldFrame';
import { SheetTitle } from '../../ui/SheetTitle';
import { Body } from '../../ui/Text';
import { DayGrid } from './DayGrid';
import { dayTitle } from './month';

/**
 * A calendar day (ADR 0063): a tap opens a month to pick it from. For days near today, like a routine's
 * first and last; a date of birth, decades away, is typed (`ui/DateField`).
 */
export function DayField({ label, value, onChange, today, min, error }: { label: string; value: string | null; onChange: (day: string) => void; today: string; min?: string | null; error?: string | null }) {
  const t = useTheme();
  const dialog = useDialog();
  const shown = value ? `${dayTitle(value)}${value.slice(0, 4) === today.slice(0, 4) ? '' : ` ${value.slice(0, 4)}`}` : 'Choose';
  const open = () =>
    dialog.sheet((close) => (
      <View style={{ gap: t.space.md }}>
        <SheetTitle glyph="calendar" kicker="Routine" title={label} />
        <DayGrid day={value ?? min ?? today} today={today} min={min ?? undefined} onPick={(d) => close(() => onChange(d))} />
      </View>
    ));
  return (
    <FieldFrame label={label} error={error}>
      <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
        <Body numberOfLines={1} style={[fieldTextStyle(t), { flex: 1, lineHeight: 26 }, !value && { color: t.colors.inkMuted }]}>
          {shown}
        </Body>
        <Glyph name="calendar" size={18} color={t.colors.inkMuted} />
      </Pressable>
    </FieldFrame>
  );
}
