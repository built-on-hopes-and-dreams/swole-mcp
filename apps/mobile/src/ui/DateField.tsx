import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { TextInput, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { FieldFrame, fieldTextStyle } from './FieldFrame';
import { usePlace } from './FormGroup';
import { Label } from './Text';

const SEGMENTS = [
  { key: 'd', label: 'Day', length: 2, placeholder: 'DD' },
  { key: 'm', label: 'Month', length: 2, placeholder: 'MM' },
  { key: 'y', label: 'Year', length: 4, placeholder: 'YYYY' },
] as const;

/** Real calendar date check (rejects 31 Feb) → ISO YYYY-MM-DD, else null. */
function toIso(d: string, m: string, y: string): string | null {
  if (y.length !== 4 || !d || !m) return null;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) return null;
  return date.toISOString().slice(0, 10);
}

/**
 * Day / month / year boxes with labels (unambiguous across locales), auto-advancing as each fills.
 * Reports ISO dates; `null` while incomplete or impossible. For dates decades back (a date of birth);
 * a day near today is picked from a month (`features/calendar/DayField`).
 */
export function DateField({
  label,
  value,
  onChange,
  error,
  hint,
  about,
  right,
}: {
  label: string;
  value: string | null;
  onChange: (iso: string | null, complete: boolean) => void;
  error?: string | null;
  hint?: string;
  about?: string;
  right?: ReactNode;
}) {
  const t = useTheme();
  const grouped = usePlace() !== 'none';
  const [y0, m0, d0] = value ? value.split('-') : ['', '', ''];
  const [parts, setParts] = useState<Record<'d' | 'm' | 'y', string>>({ d: d0 ?? '', m: m0 ?? '', y: y0 ?? '' });
  const [focused, setFocused] = useState(-1);
  const refs = useRef<(ComponentRef<typeof TextInput> | null)[]>([]);

  const update = (i: number, raw: string) => {
    const seg = SEGMENTS[i]!;
    const digits = raw.replace(/\D/g, '').slice(0, seg.length);
    const next = { ...parts, [seg.key]: digits };
    setParts(next);
    if (digits.length === seg.length) refs.current[i + 1]?.focus();
    const complete = next.d !== '' && next.m !== '' && next.y.length === 4;
    onChange(toIso(next.d, next.m, next.y), complete);
  };

  return (
    <FieldFrame label={label} about={about} right={right} active={focused >= 0} error={error} hint={hint}>
      {SEGMENTS.map((s, i) => (
        <View key={s.key} style={{ flex: s.length === 4 ? 1.6 : 1, flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
          <TextInput
            ref={(r) => {
              refs.current[i] = r;
            }}
            value={parts[s.key]}
            onChangeText={(x) => update(i, x)}
            onFocus={() => setFocused(i)}
            onBlur={() => setFocused(-1)}
            onKeyPress={(e) => {
              if (e.nativeEvent.key === 'Backspace' && parts[s.key] === '' && i > 0) refs.current[i - 1]?.focus();
            }}
            keyboardType="number-pad"
            maxLength={s.length}
            placeholder={s.placeholder}
            placeholderTextColor={t.colors.inkMuted}
            selectionColor={t.colors.accent}
            cursorColor={t.colors.accent}
            accessibilityLabel={`${label} ${s.label}`}
            style={[fieldTextStyle(t, grouped), { flex: 1, fontVariant: ['tabular-nums'] }]}
          />
          {i < SEGMENTS.length - 1 ? <Label>/</Label> : null}
        </View>
      ))}
    </FieldFrame>
  );
}
