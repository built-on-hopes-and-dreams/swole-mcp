import { useState } from 'react';
import type { SwoleGptMeal, SwoleGptView } from '@swole/shared';
import { SaveButton, useSave } from '../../ui/SaveButton';
import { Screen } from '../../ui/Screen';
import { Section } from '../../ui/Section';
import { SelectField } from '../../ui/SelectField';
import { usePickMeals } from './data';
import { MEAL_NAMES } from './words';

/** Meals of SwoleGPT's that they no longer have in Swole: where that food goes. */
export function Meals({ view }: { view: Extract<SwoleGptView, { state: 'meals' }> }) {
  const [picked, setPicked] = useState<Partial<Record<SwoleGptMeal, string>>>({});
  const pick = usePickMeals();
  const open = view.missing.find((m) => !picked[m]);
  const save = useSave(open ? `Choose a meal for ${MEAL_NAMES[open]}` : null, () => pick.mutateAsync(picked));
  return (
    <Screen title="SwoleGPT" footer={<SaveButton save={save} label="Continue" busy={pick.isPending} />}>
      <Section title="Which meal gets this food?">
        {view.missing.map((m) => (
          <SelectField key={m} label={MEAL_NAMES[m]} value={picked[m] ?? null} options={view.slots.map((s) => ({ value: s.id, label: s.name }))} error={save.tried && !picked[m] ? 'Required' : null} onChange={(id) => setPicked((p) => ({ ...p, [m]: id }))} />
        ))}
      </Section>
    </Screen>
  );
}
