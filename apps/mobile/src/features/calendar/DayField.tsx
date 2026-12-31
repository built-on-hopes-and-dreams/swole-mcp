import { View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { useDialog } from '../../ui/dialog/DialogHost';
import { PickField } from '../../ui/PickField';
import { SheetTitle } from '../../ui/SheetTitle';
import { DayGrid } from './DayGrid';
import { dayLabel } from '../routines/format';

/**
 * A calendar day (ADR 0063): a tap opens a month to pick it from. For days near today, like a routine's
 * first and last; a date of birth, decades away, is typed (`ui/DateField`).
 */
export function DayField({ label, value, onChange, today, min, error }: { label: string; value: string | null; onChange: (day: string) => void; today: string; min?: string | null; error?: string | null }) {
  const t = useTheme();
  const dialog = useDialog();
  const shown = value ? dayLabel(value, today) : 'Choose';
  const open = () =>
    dialog.sheet((close) => (
      <View style={{ gap: t.space.md }}>
        <SheetTitle glyph="calendar" kicker="Routine" title={label} />
        <DayGrid day={value ?? min ?? today} today={today} min={min ?? undefined} onPick={(d) => close(() => onChange(d))} />
      </View>
    ));
  return (
    <PickField label={label} error={error} glyph="calendar" shown={shown} empty={!value} onOpen={open} />
  );
}
