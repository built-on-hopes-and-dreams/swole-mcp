import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { UNITS, joinToSI, splitSI, type Unit, type UnitId } from '@swole/shared';
import { useTheme } from '../theme/ThemeProvider';
import { FIXED_TEXT_MAX, VALUE_W, VALUE_W_WIDE } from './cellSize';
import { fieldBoxStyle } from './FieldFrame';
import { fieldTextStyle } from './fieldText';
import { usePlace } from './FormGroup';
import { SettingRow } from './SettingRow';
import { Label } from './Text';

const toText = (n: number | undefined) => (n === undefined || Number.isNaN(n) ? '' : String(n));

/** Leading parts are unbounded by the unit; 4 whole digits covers any body/lift value. */
const MAX_WHOLE_DIGITS = 4;

/**
 * Accepts "82,5" and "82.5"; limits decimals to what the unit shows and whole digits to what the
 * part can hold (inches < 12 → 2 digits), so a stray paste can't fill the box.
 */
function clean(raw: string, part: { decimals: number; max?: number }): string {
  const s = raw.replace(',', '.').replace(/[^0-9.]/g, '');
  const [w = '', ...rest] = s.split('.');
  const whole = w.slice(0, part.max === undefined ? MAX_WHOLE_DIGITS : String(Math.ceil(part.max) - 1).length);
  if (part.decimals === 0 || rest.length === 0) return whole;
  return `${whole}.${rest.join('').slice(0, part.decimals)}`;
}

/**
 * A measurement typed in the user's unit and reported in SI. Compound units (ft + in, st + lb)
 * render one box per part, beside the name as every number in a form is. The typed text is the source of truth while editing — we never
 * re-derive it from SI mid-edit, so values don't drift through rounding. Key it by unit so a unit
 * change starts from the converted value.
 */
export function QuantityField({
  label,
  unit,
  valueSI,
  onChangeSI,
  error,
  about,
}: {
  label: string;
  unit: UnitId;
  valueSI: number | null;
  onChangeSI: (si: number | null) => void;
  error?: string | null;
  about?: string;
}) {
  const t = useTheme();
  const grouped = usePlace() !== 'none';
  const look = grouped ? 'filled' : 'outlined';
  const u: Unit = UNITS[unit];
  const parts = u.parts ?? [{ symbol: u.symbol, factor: u.factor, decimals: u.decimals }];
  const [texts, setTexts] = useState<string[]>(() =>
    valueSI === null ? parts.map(() => '') : splitSI(unit, valueSI).map(toText),
  );
  const [focused, setFocused] = useState(-1);

  const update = (i: number, raw: string) => {
    const next = texts.map((x, j) => (j === i ? clean(raw, parts[i]!) : x));
    setTexts(next);
    if (next.every((x) => x === '' || x === '.')) return onChangeSI(null);
    const nums = next.map((x) => (x === '' || x === '.' ? 0 : Number(x)));
    const max = parts[i]!.max;
    if (i > 0 && max !== undefined && nums[i]! >= max) {
      // 5 ft 14 in is ambiguous; flag it instead of silently carrying
      return onChangeSI(Number.NaN);
    }
    onChangeSI(joinToSI(unit, nums));
  };

  return (
    <SettingRow label={label} about={about} error={error}>
      {parts.map((p, i) => (
        <View key={p.symbol} style={[fieldBoxStyle(t, { active: focused === i, error: !!error, look }), { width: parts.length > 1 ? VALUE_W : VALUE_W_WIDE, paddingHorizontal: t.space.sm, gap: t.space.xs, marginVertical: grouped ? t.space.nest - t.space.sm : 0 }]}>
          <TextInput
            value={texts[i]}
            onChangeText={(x) => update(i, x)}
            onFocus={() => setFocused(i)}
            onBlur={() => setFocused(-1)}
            keyboardType={p.decimals > 0 ? 'decimal-pad' : 'number-pad'}
            placeholder="0"
            placeholderTextColor={t.colors.inkMuted}
            selectionColor={t.colors.accent}
            cursorColor={t.colors.accent}
            maxFontSizeMultiplier={FIXED_TEXT_MAX}
            accessibilityLabel={`${label} ${p.symbol}`}
            style={[fieldTextStyle(t), { flex: 1, fontVariant: ['tabular-nums'] }]}
          />
          <Label tone={focused === i ? 'accent' : 'muted'} maxFontSizeMultiplier={FIXED_TEXT_MAX}>{p.symbol}</Label>
        </View>
      ))}
    </SettingRow>
  );
}
