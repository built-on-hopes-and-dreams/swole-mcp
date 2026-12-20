import { router } from 'expo-router';
import { View } from 'react-native';
import { DIET, localIsoTime, offsetOf, type DayKind } from '@swole/shared';
import { useLocal } from '../../../../data/hooks';
import { quiet } from '../../../../features/diet/actions';
import { DayHeader } from '../../../../features/diet/DayHeader';
import { KindSwitch, MealSection, NutrientsSheet, TotalsBand, WorkoutMarker, timeline, type DayEntry } from '../../../../features/diet/DayParts';
import { dayTitle, useShownDay } from '../../../../features/diet/days';
import { FOOD_TABLES, useDietUnits, useFoodDay, useHideNumbers, useLifestyleSettings, useNutritionPlans } from '../../../../features/diet/hooks';
import { foodBriefs } from '../../../../features/diet/lists';
import { EntryMenu, MealMenu, copyDaySheet, type Then } from '../../../../features/diet/menus';
import { ProposedPlans } from '../../../../features/diet/ProposedPlans';
import { StackPicker } from '../../../../features/diet/StackPicker';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { Label } from '../../../../ui/Text';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { useUserScope } from '../../../../user/UserScope';

/**
 * The Food day (lifestyle 2.10): the day's meals in time order with the workout on the same timeline,
 * entry rows to change, move, copy and delete (each with Undo), the totals band against the target
 * and every nutrient one tap away, the day's kind and Complete tick, and a footer to log more. Live:
 * what an agent logs over MCP lands here and glows (X-5).
 */
export default function FoodDayScreen() {
  const t = useTheme();
  const { engine } = useUserScope();
  const dialog = useDialog();
  const day = useShownDay();
  const units = useDietUnits();
  const hide = useHideNumbers();
  const settings = useLifestyleSettings();
  const food = useFoodDay(day).data;
  const plans = useNutritionPlans(day).data;
  const ids = food ? [...new Set(food.entries.flatMap((e) => (e.foodId ? [e.foodId] : [])))] : [];
  const basis = useLocal(engine, FOOD_TABLES, () => new Map(foodBriefs(engine.sql, engine.owner, ids).map((b) => [b.id, b.basisUnit])), [ids.join(',')]);
  const then: Then = (render) => dialog.sheet(render);
  const pinned: readonly string[] = plans?.current?.pinned.length ? plans.current.pinned : settings?.dietType ? DIET.pinnedByDiet[settings.dietType as keyof typeof DIET.pinnedByDiet] : [];
  const offset = offsetOf(localIsoTime(engine.now()));
  const setStatus = (x: { kind?: DayKind; complete?: boolean }) => void quiet(engine, 'set_day_status', { day, utcOffsetMin: offset, ...x });
  const log = (slotId?: string) => router.push({ pathname: '/diet/log', params: slotId ? { slot: slotId } : {} });

  const footer = (
    <View style={{ gap: t.space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
        <Chip label="Scan" glyph="camera" onPress={() => router.push('/diet/scan')} />
        <Chip label="Describe" glyph="note" onPress={() => router.push('/diet/describe')} />
        <Chip label="Quick add" glyph="plus" onPress={() => router.push('/diet/quick')} />
        <Chip label="Stack" glyph="layers" onPress={() => dialog.sheet((close) => <StackPicker engine={engine} day={day} close={close} />)} />
        <Chip label="Copy day" glyph="calendar" disabled={!food?.entries.length} onPress={() => copyDaySheet(engine, day, then)} />
      </View>
      <PrimaryButton label="Log food" onPress={() => log()} />
    </View>
  );

  return (
    <Screen footer={footer}>
      <PageHeader eyebrow="Food" title={dayTitle(day)} />
      <View style={{ gap: t.space.lg }}>
        <DayHeader day={day} />
        {plans ? <ProposedPlans plans={plans.proposed} units={units} hide={hide} /> : null}
        {food ? (
          <>
            <TotalsBand day={food} units={units} hide={hide} onOpen={() => dialog.sheet(() => <NutrientsSheet day={food} pinned={pinned} units={units} hide={hide} onPin={null} />)} />
            {!food.target ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
                <Label style={{ flex: 1 }}>No targets yet.</Label>
                <Chip label="Set targets" onPress={() => router.push('/diet/targets')} />
              </View>
            ) : (
              <Chip label="Targets" onPress={() => router.push('/diet/targets')} />
            )}
            <KindSwitch day={food} onKind={(kind) => setStatus({ kind })} onComplete={(complete) => setStatus({ complete })} />
            <AgentAdding root="food_entries" thing="food" />
            <Meals day={food} basis={basis} units={units} hide={hide} then={then} onLog={log} />
          </>
        ) : (
          <View style={{ gap: t.space.md }}>
            <Skeleton width="100%" height={64} />
            <Skeleton width="60%" height={32} />
            <Skeleton width="100%" height={160} />
            <Skeleton width="100%" height={160} />
          </View>
        )}
      </View>
    </Screen>
  );
}

function Meals({ day, basis, units, hide, then, onLog }: { day: NonNullable<ReturnType<typeof useFoodDay>['data']>; basis: Map<string, 'g' | 'ml' | 'unit'>; units: ReturnType<typeof useDietUnits>; hide: boolean; then: Then; onLog: (slot?: string) => void }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const bySlot = new Map<string, DayEntry[]>();
  for (const e of day.entries) (bySlot.get(e.mealSlotId) ?? bySlot.set(e.mealSlotId, []).get(e.mealSlotId)!).push(e);
  // A meal slot renamed away (archived) keeps its entries: they show under "Other".
  const shown = new Set(day.mealSlots.map((s) => s.id));
  const other = day.entries.filter((e) => !shown.has(e.mealSlotId));
  const slots = [...day.mealSlots, ...(other.length ? [{ id: '', name: 'Other', usualTime: null }] : [])];
  const edit = (e: DayEntry) => router.push({ pathname: '/diet/entry', params: { id: e.id } });
  return (
    <View style={{ gap: t.space.lg }}>
      {timeline(slots, day.workouts).map((x) =>
        x.kind === 'workout' ? (
          <WorkoutMarker key={x.w.id} startedAt={x.w.startedAt} endedAt={x.w.endedAt} />
        ) : (
          <MealSection
            key={x.slot.id || 'other'}
            name={x.slot.name}
            usualTime={x.slot.usualTime}
            entries={x.slot.id ? (bySlot.get(x.slot.id) ?? []) : other}
            units={units}
            hide={hide}
            basisUnit={(id) => (id ? (basis.get(id) ?? null) : null)}
            onEntry={edit}
            onEntryMenu={(e) => then((close) => <EntryMenu engine={engine} e={e} day={day.day} slots={day.mealSlots} close={close} then={then} onEdit={() => edit(e)} />)}
            onMealMenu={
              x.slot.id && bySlot.get(x.slot.id)?.length
                ? () => then((close) => <MealMenu engine={engine} slot={x.slot} entries={bySlot.get(x.slot.id)!} day={day.day} slots={day.mealSlots} close={close} then={then} />)
                : null
            }
            onAdd={() => onLog(x.slot.id || undefined)}
          />
        ),
      )}
    </View>
  );
}
