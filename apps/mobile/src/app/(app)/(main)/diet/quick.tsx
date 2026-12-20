import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { nearestSlot, UNITS, type NutrientId } from '@swole/shared';
import { quiet } from '../../../../features/diet/actions';
import { atOnDay, dayTitle, useShownDay } from '../../../../features/diet/days';
import { useDietUnits, useFoodDay } from '../../../../features/diet/hooks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { Field } from '../../../../ui/Field';
import { FieldFrame } from '../../../../ui/FieldFrame';
import { NumberCell } from '../../../../ui/NumberCell';
import { Display, Label } from '../../../../ui/Text';
import { useUserScope } from '../../../../user/UserScope';

/** Grams typed for each macro a quick add takes besides energy (D-1: "calories, macros and alcohol with a label"). */
const GRAMS: { id: NutrientId; label: string }[] = [
  { id: 'protein_g', label: 'Protein (g)' },
  { id: 'carbohydrate_g', label: 'Carbohydrate (g)' },
  { id: 'fat_g', label: 'Fat (g)' },
  { id: 'alcohol_g', label: 'Alcohol (g)' },
];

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
      heightRatio={0.86}
      header={
        <View style={{ gap: t.space.xs }}>
          <Label>{dayTitle(day)}</Label>
          <Display size={24}>Quick add</Display>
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
  const [values, setValues] = useState<Partial<Record<NutrientId, number>>>({});
  const ok = label.trim().length > 0 && values.energy_j != null && !!slot;
  const add = async () => {
    if (!ok) return;
    const r = await quiet(engine, 'log_food', { items: [{ quick: { label: label.trim(), values } }], at: atOnDay(day, engine.now(), slot!.usualTime), mealSlotId: slot!.id, origin: 'quick' });
    if (r) drawer.close();
  };
  const set = (id: NutrientId, v: number | null) => setValues((x) => ({ ...x, [id]: v ?? undefined }));
  return (
    <View style={{ flex: 1, paddingHorizontal: t.space.lg, gap: t.space.md }}>
      <Field label="Label" value={label} onChangeText={setLabel} maxLength={80} placeholder="Wedding buffet, office samosa…" autoFocus={!start} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Meal">
        {slots.map((s) => (
          <Chip key={s.id} label={s.name} active={slot?.id === s.id} onPress={() => setPicked(s.id)} />
        ))}
      </View>
      <FieldFrame label={`Energy (${UNITS[units.energy].symbol})`}>
        <NumberCell si={values.energy_j} unit={units.energy} locked={false} label="Energy" group="quick" order={0} onCommit={(si) => set('energy_j', si)} />
      </FieldFrame>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.md }}>
        {GRAMS.map((g, i) => (
          <View key={g.id} style={{ flexBasis: '45%', flexGrow: 1 }}>
            <FieldFrame label={g.label}>
              <NumberCell si={values[g.id]} unit={null} fraction locked={false} label={g.label} group="quick" order={i + 1} onCommit={(si) => set(g.id, si)} />
            </FieldFrame>
          </View>
        ))}
      </View>
      <PrimaryButton label="Add" disabled={!ok} onPress={() => void add()} />
      {values.energy_j == null ? <Label>Energy is needed; anything else left empty stays unknown.</Label> : null}
    </View>
  );
}
