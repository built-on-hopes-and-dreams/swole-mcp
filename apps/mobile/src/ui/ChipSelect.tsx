import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Chip } from './Chip';
import { Label } from './Text';

/** Pick any number from a short list, as wrapped chips under a label (muscles, equipment). */
export function ChipSelect<V extends string>({
  label,
  hint,
  error,
  options,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  options: readonly { value: V; label: string }[];
  value: readonly V[];
  onChange: (value: V[]) => void;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }} accessibilityLabel={label}>
      <Label>{label}</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <Chip
              key={o.value}
              label={o.label}
              active={on}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
            />
          );
        })}
      </View>
      {error ? <Label tone="danger">{error}</Label> : hint ? <Label>{hint}</Label> : null}
    </View>
  );
}

/** Pick exactly one from a short list, as wrapped chips under a label (sides, body weight). */
export function ChipChoice<V extends string>({
  label,
  hint,
  options,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  /** A disabled option stays visible, greyed out (it explains a rule better than hiding it). */
  options: readonly { value: V; label: string; disabled?: boolean }[];
  value: V;
  onChange: (value: V) => void;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }} accessibilityLabel={label} accessibilityRole="radiogroup">
      <Label>{label}</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
        {options.map((o) => {
          const on = value === o.value;
          return (
            <Chip
              key={o.value}
              label={o.label}
              active={on}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, disabled: !!o.disabled }}
              disabled={o.disabled}
              onPress={() => onChange(o.value)}
            />
          );
        })}
      </View>
      {hint ? <Label>{hint}</Label> : null}
    </View>
  );
}
