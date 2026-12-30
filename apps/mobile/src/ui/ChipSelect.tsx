import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Chip } from './Chip';
import { GroupRow, usePlace } from './FormGroup';
import { useProblemInView } from './keypad/KeypadScrollView';
import { InfoButton } from './InfoButton';
import { Body, Label } from './Text';

interface FieldProps<V extends string> {
  label: string;
  about?: string;
  hint?: string;
  error?: string | null;
  options: readonly { value: V; label: string }[];
}

/** A short list as wrapped chips under its label. */
function ChipField<V extends string>({ label, about, hint, error, options, role, isOn, onPress }: FieldProps<V> & { role: 'checkbox' | 'radio'; isOn: (v: V) => boolean; onPress: (v: V) => void }) {
  const t = useTheme();
  const problem = useProblemInView(error);
  const grouped = usePlace() !== 'none';
  return (
    <GroupRow>
      <View ref={problem} collapsable={false} style={{ gap: t.space.sm }} accessibilityLabel={label} accessibilityRole={role === 'radio' ? 'radiogroup' : undefined}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {grouped ? <Body style={{ flexShrink: 1 }}>{label}</Body> : <Label style={{ flexShrink: 1 }}>{label}</Label>}
          {about ? <InfoButton title={label} about={[{ text: about }]} /> : null}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
          {options.map((o) => {
            const on = isOn(o.value);
            return <Chip key={o.value} label={o.label} active={on} accessibilityRole={role} accessibilityState={role === 'radio' ? { selected: on } : { checked: on }} onPress={() => onPress(o.value)} />;
          })}
        </View>
        {error ? <Label tone="danger">{error}</Label> : hint ? <Label>{hint}</Label> : null}
      </View>
    </GroupRow>
  );
}

/** Pick any number from a short list, as wrapped chips under a label (muscles, equipment). */
export function ChipSelect<V extends string>({ value, onChange, ...field }: FieldProps<V> & { value: readonly V[]; onChange: (value: V[]) => void }) {
  return <ChipField {...field} role="checkbox" isOn={(v) => value.includes(v)} onPress={(v) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])} />;
}

/** Pick exactly one from a short list, as wrapped chips under a label (sides, body weight). */
export function ChipChoice<V extends string>({ value, onChange, ...field }: Omit<FieldProps<V>, 'error'> & { /** Null: nothing chosen yet. */ value: V | null; onChange: (value: V) => void }) {
  return <ChipField {...field} role="radio" isOn={(v) => v === value} onPress={onChange} />;
}
