import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { nearestSlot } from '@swole/shared';
import { quiet } from '../../../../features/diet/actions';
import { atOnDay, dayTitle, useShownDay } from '../../../../features/diet/days';
import { useDietUnits, useFoodDay } from '../../../../features/diet/hooks';
import { QuickValues, type QuickNumbers } from '../../../../features/diet/QuickValues';
import { useTheme } from '../../../../theme/ThemeProvider';
import { SaveButton, useSave } from '../../../../ui/SaveButton';
import { Chip } from '../../../../ui/Chip';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { Field } from '../../../../ui/Field';
import { Display, Label } from '../../../../ui/Text';
import { useUserScope } from '../../../../user/UserScope';
import { ChipWrap } from '../../../../ui/ChipWrap';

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
      header={
        <View style={{ gap: t.space.xs }}>
          <Label>{dayTitle(day)}</Label>
          <Display size={t.type.title}>Quick add</Display>
        </View>
      }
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
  const slots = useFoodDay(day).data?.mealSlots ?? [];
  const [picked, setPicked] = useState(slotParam);
  const slot = slots.find((s) => s.id === picked) ?? nearestSlot(slots, atOnDay(day, engine.now()));
  const [label, setLabel] = useState(start);
  const [values, setValues] = useState<QuickNumbers>({});
  const problem = !label.trim() ? 'Give it a label' : values.energy_j == null ? 'Energy is needed' : !slot ? 'Pick a meal' : null;
  const add = useSave(problem, async () => {
    const r = await quiet(engine, 'log_food', { items: [{ quick: { label: label.trim(), values } }], at: atOnDay(day, engine.now(), slot!.usualTime), mealSlotId: slot!.id, origin: 'quick' });
    if (r) drawer.close();
  });
  return (
    <View style={{ flexGrow: 1, paddingHorizontal: t.space.lg, gap: t.space.md }}>
      <Field label="Label" value={label} onChangeText={setLabel} maxLength={80} placeholder="Wedding buffet, office samosa…" autoFocus={!start} />
      <ChipWrap label="Meal">
        {slots.map((s) => (
          <Chip key={s.id} label={s.name} active={slot?.id === s.id} onPress={() => setPicked(s.id)} />
        ))}
      </ChipWrap>
      <QuickValues values={values} units={units} group="quick" onChange={setValues} />
      <SaveButton label="Add" save={add} />
      {values.energy_j == null ? <Label>Energy is needed; anything else left empty stays unknown.</Label> : null}
    </View>
  );
}
