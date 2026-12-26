import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Chip } from './Chip';
import { GroupRow, usePlace } from './FormGroup';
import { useProblemInView } from './keypad/KeypadScrollView';
import { InfoButton } from './InfoButton';
import { Body, Label } from './Text';

/** Pick any number from a short list, as wrapped chips under a label (muscles, equipment). */
export function ChipSelect<V extends string>({
  label,
  about,
  hint,
  error,
  options,
  value,
  onChange,
}: {
  label: string;
  about?: string;
  hint?: string;
  error?: string | null;
  options: readonly { value: V; label: string }[];
  value: readonly V[];
  onChange: (value: V[]) => void;
}) {
  const t = useTheme();
  const problem = useProblemInView(error);
  const grouped = usePlace() !== 'none';
  return (
    <GroupRow>
    <View ref={problem} collapsable={false} style={{ gap: t.space.sm }} accessibilityLabel={label}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {grouped ? <Body style={{ flexShrink: 1 }}>{label}</Body> : <Label style={{ flexShrink: 1 }}>{label}</Label>}
        {about ? <InfoButton title={label} about={[{ text: about }]} /> : null}
      </View>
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
    </GroupRow>
  );
}

/** Pick exactly one from a short list, as wrapped chips under a label (sides, body weight). */
export function ChipChoice<V extends string>({
  label,
  about,
  hint,
  options,
  value,
  onChange,
}: {
  label: string;
  about?: string;
  hint?: string;
  options: readonly { value: V; label: string }[];
  value: V;
  onChange: (value: V) => void;
}) {
  const t = useTheme();
  const grouped = usePlace() !== 'none';
  return (
    <GroupRow>
    <View style={{ gap: t.space.sm }} accessibilityLabel={label} accessibilityRole="radiogroup">
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {grouped ? <Body style={{ flexShrink: 1 }}>{label}</Body> : <Label style={{ flexShrink: 1 }}>{label}</Label>}
        {about ? <InfoButton title={label} about={[{ text: about }]} /> : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
        {options.map((o) => {
          const on = value === o.value;
          return (
            <Chip
              key={o.value}
              label={o.label}
              active={on}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(o.value)}
            />
          );
        })}
      </View>
      {hint ? <Label>{hint}</Label> : null}
    </View>
    </GroupRow>
  );
}
