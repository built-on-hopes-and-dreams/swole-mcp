import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { quiet } from '../../../../features/diet/actions';
import { atOnDay, dayTitle, useShownDay } from '../../../../features/diet/days';
import { useDietUnits } from '../../../../features/diet/hooks';
import { MealChips, useMeal } from '../../../../features/diet/MealChips';
import { QuickValues, type NutrientValues } from '../../../../features/diet/NutrientGroups';
import { useTheme } from '../../../../theme/ThemeProvider';
import { SaveButton, useSave } from '../../../../ui/SaveButton';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { Field } from '../../../../ui/Field';
import { Label } from '../../../../ui/Text';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Quick add (D-1): a label, energy and any of protein, carbohydrate, fat and alcohol, for a meal with
 * no better match. Energy is typed in the user's unit and stored in joules; what is left empty stays
 * unknown (principle 3), never zero.
 */
export default function QuickAdd() {
  const params = useLocalSearchParams<{ slot?: string; label?: string }>();
  const t = useTheme();
  const day = useShownDay();
  return (
    <Drawer
      heightRatio={t.size.drawer.xl}
      over={dayTitle(day)}
      title="Quick add"
    >
      <QuickForm day={day} slotParam={params.slot ?? null} label={params.label ?? ''} />
    </Drawer>
  );
}

function QuickForm({ day, slotParam, label: start }: { day: string; slotParam: string | null; label: string }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const drawer = useDrawer();
  const units = useDietUnits();
  const { slots, slot, pick } = useMeal(day, slotParam);
  const [label, setLabel] = useState(start);
  const [values, setValues] = useState<NutrientValues>({});
  const problem = !label.trim() ? 'Give it a label' : values.energy_j == null ? 'Energy is needed' : !slot ? 'Pick a meal' : null;
  const add = useSave(problem, async () => {
    const r = await quiet(engine, 'log_food', { items: [{ quick: { label: label.trim(), values } }], at: atOnDay(day, engine.now(), slot!.usualTime), mealSlotId: slot!.id, origin: 'quick' });
    if (r) drawer.close();
  });
  return (
    <View style={{ flexGrow: 1, paddingHorizontal: t.space.lg, gap: t.space.md }}>
      <Field label="Label" value={label} onChangeText={setLabel} maxLength={80} placeholder="Wedding buffet, office samosa…" autoFocus={!start} />
      <MealChips slots={slots} value={slot?.id ?? null} onPick={pick} />
      <QuickValues values={values} units={units} group="quick" onChange={setValues} />
      <SaveButton label="Add" save={add} />
    </View>
  );
}
