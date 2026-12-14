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
