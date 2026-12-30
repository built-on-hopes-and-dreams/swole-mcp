import { Fragment, useState } from 'react';
import { LABEL_NUTRIENTS, NUTRIENT_IDS, UNITS, groupNutrients, type NutrientId } from '@swole/shared';
import { CellField } from '../../ui/CellField';
import { Collapsible } from '../../ui/Collapsible';
import { GroupName } from '../../ui/FormGroup';
import { NavRow } from '../../ui/NavRow';
import { NumberCell } from '../../ui/NumberCell';
import type { DietUnits } from './format';

const GROUPS = groupNutrients();
const PLACE = new Map(GROUPS.flatMap((g) => g.nutrients).map((n, i) => [n.id, i]));
const ON_LABELS: ReadonlySet<NutrientId> = new Set(LABEL_NUTRIENTS);

/**
 * A food's nutrients as fields (2.10), in the app's one order: those on nearly every label always, the rest of each
 * group under them, and the groups' names, once More is pressed. No field moves to another place when it opens.
 */
export function NutrientFields({ values, units, read, readFrom, energyError, onChange }: { values: Partial<Record<NutrientId, number>>; units: DietUnits; read: ReadonlySet<string>; readFrom: string; energyError: string | null; onChange: (id: NutrientId, value: number | undefined) => void }) {
  const [more, setMore] = useState(false);
  const cell = ({ id, label, unit }: (typeof GROUPS)[number]['nutrients'][number]) => (
    <CellField key={id} label={`${label} (${unit === 'J' ? UNITS[units.energy].symbol : unit === 'ug' ? 'µg' : unit})`} hint={read.has(id) ? `${readFrom}, check it` : undefined} error={id === 'energy_j' ? energyError : null}>
      <NumberCell si={values[id]} unit={unit === 'J' ? units.energy : null} fraction={unit !== 'J'} locked={false} label={label} group="food-values" order={PLACE.get(id)!} hidden={!more && !ON_LABELS.has(id)} onCommit={(si) => onChange(id, si ?? undefined)} />
    </CellField>
  );
  return (
    <>
      {GROUPS.map((g) => (
        <Fragment key={g.id}>
          <Collapsible open={more} resize="instant"><GroupName>{g.label}</GroupName></Collapsible>
          {g.nutrients.filter((n) => ON_LABELS.has(n.id)).map(cell)}
          <Collapsible open={more} resize="instant">{g.nutrients.filter((n) => !ON_LABELS.has(n.id)).map(cell)}</Collapsible>
        </Fragment>
      ))}
      <NavRow title={more ? 'Fewer nutrients' : `More nutrients (${NUTRIENT_IDS.length - LABEL_NUTRIENTS.length})`} tone="accent" onPress={() => setMore(!more)} />
    </>
  );
}
