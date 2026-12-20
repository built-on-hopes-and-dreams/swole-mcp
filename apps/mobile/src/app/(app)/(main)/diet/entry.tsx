import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { UNITS, type FoodEntry } from '@swole/shared';
import { useAggregate, useLiveDraft } from '../../../../data/hooks';
import { useLiveMarkView } from '../../../../data/useMarks';
import { guarded, undoable } from '../../../../features/diet/actions';
import { basisCellUnit, basisToSI, siToBasis } from '../../../../features/diet/format';
import { useDietUnits, useFood, useFoodDay } from '../../../../features/diet/hooks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { AgentEditScope } from '../../../../ui/AgentEdit';
import { PrimaryButton } from '../../../../ui/Button';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { Chip } from '../../../../ui/Chip';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { Field } from '../../../../ui/Field';
import { FieldFrame } from '../../../../ui/FieldFrame';
import { NumberCell } from '../../../../ui/NumberCell';
import { Skeleton } from '../../../../ui/Skeleton';
import { Display, Label } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { useUserScope } from '../../../../user/UserScope';

import { CLOCK_TIME as TIME } from '../../../../features/lifestyle/time';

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
      heightRatio={0.8}
      header={
        <View style={{ gap: t.space.xs }}>
          <Label>Change</Label>
          <Display size={24} numberOfLines={2}>
            {name || ' '}
          </Display>
        </View>
      }
    >
      {entry ? <EntryForm entry={entry.value} version={String(entry.root.version)} basisUnit={food?.current.basisUnit ?? null} /> : <Skeleton width="100%" height={200} />}
    </Drawer>
  );
}

function EntryForm({ entry, version, basisUnit }: { entry: FoodEntry; version: string; basisUnit: 'g' | 'ml' | 'unit' | null }) {
  const t = useTheme();
  const { engine, marks } = useUserScope();
  const drawer = useDrawer();
  const units = useDietUnits();
  const slots = useFoodDay(entry.at.slice(0, 10)).data?.mealSlots ?? [];
  const seedOf = (e: FoodEntry) => ({ quantity: e.quantity, time: e.at.slice(11, 16), slot: e.mealSlotId, note: e.note, label: e.quickLabel ?? '', quick: e.quick ?? {} });
  const [seed, setSeed] = useState(() => ({ form: seedOf(entry), version }));
  const [form, setForm] = useState(seed.form);
  const dirty = JSON.stringify(form) !== JSON.stringify(seed.form);
  const reload = () => {
    const next = { form: seedOf(entry), version };
    setSeed(next);
    setForm(next.form);
  };
  const live = useLiveDraft(engine, { root: 'food_entries', key: { id: entry.id }, base: seed.version, dirty, reload });
  const agent = useLiveMarkView(marks, 'food_entries', entry.id, dirty);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const timeOk = TIME.test(form.time);
  const quick = !entry.food;
  const save = async () => {
    if (!timeOk || form.quantity <= 0) return;
    const at = form.time !== seed.form.time ? `${entry.at.slice(0, 11)}${form.time}:00.000${entry.at.slice(23)}` : undefined;
    const r = await guarded(() =>
      engine.run('update_food_entry', {
        entryId: entry.id,
        version: seed.version,
        ...(form.quantity !== seed.form.quantity && !quick ? (entry.portion ? { quantity: form.quantity } : { amount: form.quantity }) : {}),
        ...(at ? { at } : {}),
        ...(form.slot !== seed.form.slot ? { mealSlotId: form.slot } : {}),
        ...(form.note !== seed.form.note ? { note: form.note } : {}),
        ...(quick && (form.label !== seed.form.label || JSON.stringify(form.quick) !== JSON.stringify(seed.form.quick)) ? { quick: { label: form.label.trim() || undefined, values: form.quick as Record<string, number> } } : {}),
      }),
    );
    if (r) drawer.close();
  };
  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="food entry" style={{ flex: 1, paddingHorizontal: t.space.lg, gap: t.space.md }}>
      {live.state.kind === 'changed' || live.state.kind === 'deleted' ? (
        <ChangedElsewhere kind={live.state.kind} what="entry" by={agent.latestBy} onLoad={() => {
            agent.replay();
            reload();
          }} onKeep={live.keep} onDiscard={() => drawer.close()} />
      ) : null}
      {quick ? (
        <>
          <Field label="Label" value={form.label} onChangeText={(v) => set('label', v)} maxLength={80} />
          <FieldFrame label={`Energy (${UNITS[units.energy].symbol})`}>
            <NumberCell si={(form.quick.energy_j as number | undefined) ?? undefined} unit={units.energy} locked={false} label="Energy" onCommit={(si) => set('quick', { ...form.quick, energy_j: si ?? undefined })} />
          </FieldFrame>
        </>
      ) : (
        <FieldFrame label={entry.portion ? `How many ${entry.portion.label.toLowerCase()}` : 'How much'}>
          <NumberCell
            si={entry.portion ? form.quantity : basisUnit ? basisToSI(form.quantity, basisUnit) : form.quantity}
            unit={entry.portion || !basisUnit ? null : basisCellUnit(basisUnit, units)}
            fraction={!!entry.portion || basisUnit === 'unit'}
            locked={false}
            label="Amount"
            onCommit={(si) => si != null && si > 0 && set('quantity', entry.portion || !basisUnit ? si : siToBasis(si, basisUnit))}
          />
        </FieldFrame>
      )}
      <Field label="Time" value={form.time} onChangeText={(v) => set('time', v)} placeholder="13:30" maxLength={5} keyboardType="numbers-and-punctuation" error={timeOk ? null : 'A time like 13:30'} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Meal">
        {slots.map((s) => (
          <Chip key={s.id} label={s.name} active={form.slot === s.id} onPress={() => set('slot', s.id)} />
        ))}
      </View>
      <Field label="Note" value={form.note} onChangeText={(v) => set('note', v)} maxLength={500} />
      <PrimaryButton label="Save" disabled={!dirty || !timeOk} onPress={() => void save()} />
      <TextButton
        label="Delete"
        tone="muted"
        onPress={() => drawer.close(() => void undoable(engine, 'delete_food_entry', { entryId: entry.id }, 'Deleted the entry'))}
      />
    </AgentEditScope>
  );
}
