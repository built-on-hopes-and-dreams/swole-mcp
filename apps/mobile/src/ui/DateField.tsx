import { useRef, useState, type ComponentRef } from 'react';
import { View, type TextInput } from 'react-native';
import { yearDate } from '../lib/dates';
import { useTheme } from '../theme/ThemeProvider';
import { PrimaryButton } from './Button';
import { useDialog } from './dialog/DialogHost';
import { Field } from './Field';
import { useKeyboardsGone } from './keyboard/useKeyboardsGone';
import { PickField } from './PickField';
import { ProblemText } from './ProblemText';
import { SheetTitle } from './SheetTitle';

const SEGMENTS = [
  { key: 'd', label: 'Day', length: 2, placeholder: 'DD' },
  { key: 'm', label: 'Month', length: 2, placeholder: 'MM' },
  { key: 'y', label: 'Year', length: 4, placeholder: 'YYYY' },
] as const;
type Parts = Record<(typeof SEGMENTS)[number]['key'], string>;

/** Real calendar date check (rejects 31 Feb) → ISO YYYY-MM-DD, else null. */
function toIso({ d, m, y }: Parts): string | null {
  if (y.length !== 4 || !d || !m) return null;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) return null;
  return date.toISOString().slice(0, 10);
}

/**
 * A date decades back (a date of birth): it reads as one date, and a tap opens a day, a month and a year to type, which is
 * quicker than turning to it. A day near today is picked from a month (`features/calendar/DayField`).
 */
export function DateField({ label, value, onChange, problem, error, aside }: {
  label: string;
  value: string | null;
  onChange: (iso: string) => void;
  /** What is wrong with a real date (too young), said before it is taken. */
  problem: (iso: string) => string | null;
  error?: string | null;
  /** Said quietly before the date (the age it makes). */
  aside?: string;
}) {
  const dialog = useDialog();
  const keyboardsGone = useKeyboardsGone();
  const open = async () => {
    await keyboardsGone();
    dialog.sheet((close) => <DateSheet title={label} value={value} problem={problem} onDone={(iso) => close(() => onChange(iso))} />);
  };
  return <PickField label={label} error={error} glyph="calendar" shown={value ? yearDate(value) : 'Choose'} empty={!value} aside={aside} onOpen={() => void open()} />;
}

function DateSheet({ title, value, problem, onDone }: { title: string; value: string | null; problem: (iso: string) => string | null; onDone: (iso: string) => void }) {
  const t = useTheme();
  const [y = '', m = '', d = ''] = value?.split('-') ?? [];
  const [parts, setParts] = useState<Parts>({ d, m, y });
  const refs = useRef<(ComponentRef<typeof TextInput> | null)[]>([]);
  const iso = toIso(parts);
  const wrong = iso ? problem(iso) : parts.d && parts.m && parts.y.length === 4 ? 'That date does not exist' : null;

  const update = (i: number, raw: string) => {
    const seg = SEGMENTS[i]!;
    const digits = raw.replace(/\D/g, '').slice(0, seg.length);
    setParts({ ...parts, [seg.key]: digits });
    if (digits.length === seg.length) refs.current[i + 1]?.focus();
  };

  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle glyph="calendar" kicker="Date" title={title} />
      <View style={{ flexDirection: 'row', gap: t.space.sm }}>
        {SEGMENTS.map((s, i) => (
          <View key={s.key} style={{ flex: s.length === 4 ? 1.5 : 1 }}>
            <Field
              ref={(r) => {
                refs.current[i] = r;
              }}
              label={s.label}
              accessibilityLabel={`${title} ${s.label}`}
              value={parts[s.key]}
              onChangeText={(x) => update(i, x)}
              onKeyPress={(e) => {
                if (e.nativeEvent.key === 'Backspace' && parts[s.key] === '' && i > 0) refs.current[i - 1]?.focus();
              }}
              autoFocus={i === 0}
              selectTextOnFocus
              keyboardType="number-pad"
              maxLength={s.length}
              placeholder={s.placeholder}
              style={{ fontVariant: ['tabular-nums'] }}
            />
          </View>
        ))}
      </View>
      <ProblemText text={wrong} />
      <PrimaryButton label="Done" disabled={!iso || !!wrong} onPress={() => iso && onDone(iso)} />
    </View>
  );
}
