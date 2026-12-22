import { View } from 'react-native';
import { UNITS, type NutrientId } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { FieldFrame } from '../../ui/FieldFrame';
import { NumberCell } from '../../ui/NumberCell';
import type { DietUnits } from './format';

/** Grams typed for each macro a quick add takes besides energy (D-1: "calories, macros and alcohol with a label"). */
const GRAMS: { id: NutrientId; label: string }[] = [
  { id: 'protein_g', label: 'Protein (g)' },
  { id: 'carbohydrate_g', label: 'Carbohydrate (g)' },
  { id: 'fat_g', label: 'Fat (g)' },
  { id: 'alcohol_g', label: 'Alcohol (g)' },
];

export type QuickNumbers = Partial<Record<NutrientId, number>>;

/**
 * A quick add's values (D-1), the same cells when it is added and when it is changed later ("edit any
 * past day"): energy in the user's unit, stored in joules, and protein, carbohydrate, fat and alcohol in
 * grams. A cell left empty stays unknown (principle 3), never zero.
 */
export function QuickValues({ values, units, group, onChange }: { values: QuickNumbers; units: DietUnits; group: string; onChange: (next: QuickNumbers) => void }) {
  const t = useTheme();
  const set = (id: NutrientId, v: number | null) => onChange({ ...values, [id]: v ?? undefined });
  return (
    <>
      <FieldFrame label={`Energy (${UNITS[units.energy].symbol})`}>
        <NumberCell si={values.energy_j} unit={units.energy} locked={false} label="Energy" group={group} order={0} onCommit={(si) => set('energy_j', si)} />
      </FieldFrame>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.md }}>
        {GRAMS.map((g, i) => (
          <View key={g.id} style={{ flexBasis: t.size.columns.two, flexGrow: 1 }}>
            <FieldFrame label={g.label}>
              <NumberCell si={values[g.id]} unit={null} fraction locked={false} label={g.label} group={group} order={i + 1} onCommit={(si) => set(g.id, si)} />
            </FieldFrame>
          </View>
        ))}
      </View>
    </>
  );
}
