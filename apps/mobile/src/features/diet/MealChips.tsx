import { useState } from 'react';
import { nearestSlot } from '@swole/shared';
import { Chip } from '../../ui/Chip';
import { ChipWrap } from '../../ui/ChipWrap';
import { useUserScope } from '../../user/UserScope';
import { atOnDay } from './days';
import { useFoodDay } from './hooks';

interface Slot {
  id: string;
  name: string;
}

/** Which meal of the day, one chip each. */
export function MealChips({ slots, value, onPick }: { slots: readonly Slot[]; value: string | null; onPick: (id: string) => void }) {
  return (
    <ChipWrap label="Meal">
      {slots.map((s) => (
        <Chip key={s.id} label={s.name} active={value === s.id} onPress={() => onPick(s.id)} />
      ))}
    </ChipWrap>
  );
}

/** The meal something new goes to: the one it was opened for or was picked, else the nearest one in time. */
export function useMeal(day: string, asked: string | null) {
  const { engine } = useUserScope();
  const slots = useFoodDay(day).data?.mealSlots ?? [];
  const [picked, pick] = useState(asked);
  return { slots, pick, slot: slots.find((s) => s.id === picked) ?? nearestSlot(slots, atOnDay(day, engine.now())) };
}
