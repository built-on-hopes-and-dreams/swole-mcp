/**
 * The Food day's hold menus as sheets (lifestyle 2.10 "long-press to edit, move, copy, delete"): an
 * entry's (edit, move to a meal or day, copy, delete) and a meal's (copy, save as a meal, delete).
 * Sheets render at the app root, outside the user scope, so the engine and the day come in as props.
 */
import { useState } from 'react';
import { View } from 'react-native';
import type { Engine } from '../../data/engine';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { NavList, NavRow } from '../../ui/NavRow';
import { SheetTitle } from '../../ui/SheetTitle';
import { Label } from '../../ui/Text';
import { CalendarSheet } from './DayHeader';
import type { DayEntry } from './DayParts';
import { dayTitle } from './days';
import { copyDay, copyEntries, copyMeal, deleteEntries, moveEntry, saveMealFrom } from './entryActions';
import type { FoodDay } from './FoodCard';

type Slot = FoodDay['mealSlots'][number];
/** Opens the next sheet once this one has closed (the sheet layer shows one at a time). */
export type Then = (next: (close: (after?: () => void) => void) => React.ReactNode) => void;

/** A meal slot to pick, for move and copy. */
export function SlotPick({ title, slots, current, onPick }: { title: string; slots: readonly Slot[]; current: string | null; onPick: (s: Slot) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Meal" title={title} />
      <NavList>
        {slots.map((s) => (
          <NavRow key={s.id} label={s.name} value={s.id === current ? 'Now here' : (s.usualTime ?? undefined)} onPress={() => onPick(s)} />
        ))}
      </NavList>
    </View>
  );
}

/** An entry's menu: edit, move (meal, or another day), copy to a day and meal, delete with Undo. */
export function EntryMenu({ engine, e, day, slots, close, then, onEdit }: { engine: Engine; e: DayEntry; day: string; slots: readonly Slot[]; close: (after?: () => void) => void; then: Then; onEdit: () => void }) {
  const t = useTheme();
  const pickDayThenSlot = (title: string, act: (d: string, s: Slot) => void) =>
    close(() =>
      then((c1) => (
        <CalendarSheet engine={engine} day={day} title={title} onPick={(d) => c1(() => then((c2) => <SlotPick title={`${title}: ${dayTitle(d)}`} slots={slots} current={null} onPick={(s) => c2(() => act(d, s))} />))} />
      )),
    );
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Food" title={e.name} />
      <NavList>
        <NavRow label="Change" value="Amount, time, meal, note" onPress={() => close(onEdit)} />
        <NavRow
          label="Move to another meal"
          onPress={() => close(() => then((c) => <SlotPick title="Move to" slots={slots} current={e.mealSlotId} onPick={(s) => c(() => void moveEntry(engine, e, { day, mealSlotId: s.id }, s.name))} />))}
        />
        <NavRow label="Move to another day" onPress={() => pickDayThenSlot('Move to', (d, s) => void moveEntry(engine, e, { day: d, mealSlotId: s.id }, `${s.name}, ${dayTitle(d)}`))} />
        <NavRow label="Copy to a day" onPress={() => pickDayThenSlot('Copy to', (d, s) => void copyEntries(engine, [e], { day: d, mealSlotId: s.id }, `${s.name}, ${dayTitle(d)}`))} />
        <NavRow label="Delete" tone="danger" onPress={() => close(() => void deleteEntries(engine, [e], e.name))} />
      </NavList>
    </View>
  );
}

/** A meal's menu: copy it to a day and meal, save it as a meal to log in one tap, delete it with Undo. */
export function MealMenu({ engine, slot, entries, day, slots, close, then }: { engine: Engine; slot: Slot; entries: readonly DayEntry[]; day: string; slots: readonly Slot[]; close: (after?: () => void) => void; then: Then }) {
  const t = useTheme();
  const foods = entries.filter((e) => e.foodId).length;
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Meal" title={slot.name} />
      <NavList>
        <NavRow
          label="Copy to a day"
          onPress={() =>
            close(() =>
              then((c1) => (
                <CalendarSheet
                  engine={engine}
                  day={day}
                  title="Copy meal to"
                  onPick={(d) => c1(() => then((c2) => <SlotPick title={`Copy to ${dayTitle(d)}`} slots={slots} current={null} onPick={(s) => c2(() => void copyMeal(engine, day, slot.id, d, s.id, `${s.name}, ${dayTitle(d)}`))} />))}
                />
              )),
            )
          }
        />
        {foods ? <NavRow label="Save as a meal" value={`${foods} foods, logged in one tap`} onPress={() => close(() => then((c) => <SaveMealSheet engine={engine} entries={entries} suggested={slot.name} close={c} />))} /> : null}
        <NavRow label="Delete the meal" tone="danger" onPress={() => close(() => void deleteEntries(engine, entries, `${slot.name} (${entries.length} foods)`))} />
      </NavList>
    </View>
  );
}

function SaveMealSheet({ engine, entries, suggested, close }: { engine: Engine; entries: readonly DayEntry[]; suggested: string; close: (after?: () => void) => void }) {
  const t = useTheme();
  const [name, setName] = useState(`Usual ${suggested.toLowerCase()}`);
  const quick = entries.filter((e) => !e.foodId).length;
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Saved meal" title="Save this meal" />
      <Field label="Name" value={name} onChangeText={setName} maxLength={80} autoFocus />
      {quick ? <Label>{`${quick} quick ${quick === 1 ? 'add stays' : 'adds stay'} out: a saved meal holds foods.`}</Label> : null}
      <GhostButton label="Save meal" tone="accent" solid disabled={!name.trim()} onPress={() => close(() => void saveMealFrom(engine, name.trim(), entries))} />
    </View>
  );
}

/** Copy the whole day to another day (D-1). */
export function copyDaySheet(engine: Engine, day: string, then: Then) {
  then((c) => <CalendarSheet engine={engine} day={day} title="Copy this day to" onPick={(d) => c(() => void copyDay(engine, day, d, dayTitle(d)))} />);
}
