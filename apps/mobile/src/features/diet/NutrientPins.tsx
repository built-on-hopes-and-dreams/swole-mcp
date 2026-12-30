import { NUTRIENT_IDS, groupNutrients } from '@swole/shared';
import { Chip } from '../../ui/Chip';
import { ChipWrap } from '../../ui/ChipWrap';

/** Which nutrients stand on top of the day's (D-8), chosen from each group. Energy always shows, so it is no choice. */
export function NutrientPins({ pinned, onChange }: { pinned: readonly string[]; onChange: (pinned: string[]) => void }) {
  return groupNutrients(NUTRIENT_IDS.filter((id) => id !== 'energy_j')).map((g) => (
    <ChipWrap key={g.id} title={g.label}>
      {g.nutrients.map(({ id, label }) => (
        <Chip key={id} label={label} active={pinned.includes(id)} onPress={() => onChange(pinned.includes(id) ? pinned.filter((x) => x !== id) : [...pinned, id])} />
      ))}
    </ChipWrap>
  ));
}
