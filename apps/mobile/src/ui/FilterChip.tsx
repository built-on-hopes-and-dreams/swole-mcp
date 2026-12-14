import { View } from 'react-native';
import { Chip } from './Chip';
import { useAnchoredPicker } from './picker/useAnchoredPicker';
import type { PickerOption } from './picker/PickerHost';

const ANY = '__any__';

/**
 * A chip that narrows a list to one value of a kind (muscle, equipment, …). Tap opens the shared
 * picker over the chip; "Any" clears it. The chip reads the kind when clear and the value when set.
 */
export function FilterChip<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: V | null;
  options: readonly PickerOption<V>[];
  onChange: (value: V | null) => void;
}) {
  const picker = useAnchoredPicker();
  const current = options.find((o) => o.value === value);
  return (
    <View ref={picker.ref} collapsable={false}>
      <Chip
        label={current?.label ?? label}
        glyph="chevron.down"
        active={!!current}
        accessibilityLabel={`${label}: ${current?.label ?? 'any'}`}
        onPress={() =>
          picker.open<string>({
            label,
            options: [{ value: ANY, label: 'Any' }, ...options],
            selected: value ?? ANY,
            width: 220,
            onSelect: (v) => onChange(v === ANY ? null : (v as V)),
          })
        }
      />
    </View>
  );
}

/** On/off chip (Favourites, Mine). */
export function ToggleChip({ label, on, onChange, glyph }: { label: string; on: boolean; onChange: (on: boolean) => void; glyph?: Parameters<typeof Chip>[0]['glyph'] }) {
  return <Chip label={label} glyph={glyph} active={on} accessibilityState={{ selected: on }} onPress={() => onChange(!on)} />;
}
