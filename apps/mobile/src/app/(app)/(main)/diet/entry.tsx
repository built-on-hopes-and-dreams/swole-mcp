import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import type { FoodEntry } from '@swole/shared';
import { useAggregate } from '../../../../data/hooks';
import { guarded, undoable } from '../../../../features/diet/actions';
import { basisCellUnit, basisToSI, siToBasis } from '../../../../features/diet/format';
import { useDietUnits, useFood, useFoodDay } from '../../../../features/diet/hooks';
import { MealChips } from '../../../../features/diet/MealChips';
import { EditorDrawer } from '../../../../features/live/LiveForm';
import { useLiveForm } from '../../../../features/live/useLiveForm';
import { useSave } from '../../../../ui/SaveButton';
import { QuickValues, type NutrientValues } from '../../../../features/diet/NutrientGroups';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { Field } from '../../../../ui/Field';
import { CellField } from '../../../../ui/CellField';
import { NumberCell } from '../../../../ui/NumberCell';
import { Skeleton } from '../../../../ui/Skeleton';
import { Label } from '../../../../ui/Text';
import { TimeField } from '../../../../ui/TimeField';
import { useUserScope } from '../../../../user/UserScope';

import { clockOf } from '../../../../features/lifestyle/time';

/**
 * Change one entry (lifestyle 2.10, D-1 "edit any past day"): how much, the time, the meal, a note; a
 * quick add's label and values. Live: an agent's change to this entry while it is open reloads it,
 * or asks when there are unsaved changes (ADR 0030).
 */
export default function EntrySheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { engine } = useUserScope();
  const t = useTheme();
  const entry = useAggregate(engine, 'food_entry', id ? { id } : null, ['food_entries', 'food_entry_quick_values']);
  const food = useFood(entry?.value.food?.id ?? null)?.value ?? null;
  const name = entry ? (entry.value.food ? (food?.current.name ?? '') : (entry.value.quickLabel ?? 'Quick add')) : '';
  return (
    <Drawer
      heightRatio={t.size.drawer.lg}
      over="Change"
      title={name || ' '}
    >
      {entry ? <EntryForm entry={entry.value} version={String(entry.root.version)} basisUnit={food?.current.basisUnit ?? null} /> : <Skeleton width="100%" height={t.size.skeleton.form} />}
    </Drawer>
  );
}

function EntryForm({ entry, version, basisUnit }: { entry: FoodEntry; version: string; basisUnit: 'g' | 'ml' | 'unit' | null }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const drawer = useDrawer();
  const units = useDietUnits();
  const slots = useFoodDay(entry.at.slice(0, 10)).data?.mealSlots ?? [];
  const f = useLiveForm({
    root: 'food_entries',
    id: entry.id,
    what: 'food entry',
    read: () => ({ version, form: { quantity: entry.quantity, time: clockOf(entry.at), slot: entry.mealSlotId, note: entry.note, label: entry.quickLabel ?? '', quick: entry.quick ?? {} } }),
  });
  const { form, base, set } = f;
  const quick = !entry.food;
  const save = useSave(form.quantity > 0 ? null : 'Put in a number first', async () => {
    const at = form.time !== base.time ? `${entry.at.slice(0, 11)}${form.time}:00.000${entry.at.slice(23)}` : undefined;
    const r = await guarded(() =>
      engine.run('update_food_entry', {
        entryId: entry.id,
        version: f.version ?? undefined,
        ...(form.quantity !== base.quantity && !quick ? (entry.portion ? { quantity: form.quantity } : { amount: form.quantity }) : {}),
        ...(at ? { at } : {}),
        ...(form.slot !== base.slot ? { mealSlotId: form.slot } : {}),
        ...(form.note !== base.note ? { note: form.note } : {}),
        ...(quick && (form.label !== base.label || JSON.stringify(form.quick) !== JSON.stringify(base.quick)) ? { quick: { label: form.label.trim() || undefined, values: form.quick as Record<string, number> } } : {}),
      }),
    );
    if (r) drawer.close();
  });
  return (
    <EditorDrawer of={f} called="entry" save={save} remove={() => undoable(engine, 'delete_food_entry', { entryId: entry.id }, 'Deleted the entry')}>
      {quick ? (
        <>
          <Field label="Label" value={form.label} onChangeText={(v) => set('label', v)} maxLength={80} />
          <QuickValues values={form.quick as NutrientValues} units={units} group="entry-quick" onChange={(v) => set('quick', v)} />
        </>
      ) : (
        <CellField label={entry.portion ? `How many ${entry.portion.label.toLowerCase()}` : 'How much'}>
          <NumberCell
            si={entry.portion ? form.quantity : basisUnit ? basisToSI(form.quantity, basisUnit) : form.quantity}
            unit={entry.portion || !basisUnit ? null : basisCellUnit(basisUnit, units)}
            fraction={!!entry.portion || basisUnit === 'unit'}
            locked={false}
            label="Amount"
            onCommit={(si) => si != null && si > 0 && set('quantity', entry.portion || !basisUnit ? si : siToBasis(si, basisUnit))}
          />
        </CellField>
      )}
      <TimeField label="Time" value={form.time} onChange={(v) => set('time', v)} start={form.time} />
      <MealChips slots={slots} value={form.slot} onPick={(slot) => set('slot', slot)} />
      <Field label="Note" value={form.note} onChangeText={(v) => set('note', v)} maxLength={500} />
    </EditorDrawer>
  );
}
