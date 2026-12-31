import { Card } from '../../../../ui/Card';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { askForNotifications } from '../../../../features/notifications/permission';
import { MealReminderRow } from '../../../../features/notifications/ReminderRow';
import { guarded, quiet } from '../../../../features/diet/actions';
import { today } from '../../../../features/diet/days';
import { useFoodDay } from '../../../../features/diet/hooks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Field } from '../../../../ui/Field';
import { FieldPair } from '../../../../ui/FieldPair';
import { IconButton } from '../../../../ui/IconButton';
import { SaveButton, useSave } from '../../../../ui/SaveButton';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { TimeField } from '../../../../ui/TimeField';
import { TextButton } from '../../../../ui/TextButton';
import { useUserScope } from '../../../../user/UserScope';

interface Row {
  key: string;
  id: string | null;
  name: string;
  time: string;
}
let keys = 0;

/**
 * Meal slots (D-12): rename, reorder, add and remove the meals a day is split into, with their usual
 * times (sehri at 04:00, iftar). A removed slot keeps its past entries. A food logged without a slot
 * goes in the slot nearest its time. Each has its own meal-logging reminder (X-11), whose switch applies at once; the names and times save together.
 */
export default function MealSlots() {
  const t = useTheme();
  const day = useFoodDay(today()).data;
  if (!day)
    return (
      <Screen title="Meals">
        <Skeleton width="100%" height={t.size.skeleton.sheet} />
      </Screen>
    );
  return <Editor slots={day.mealSlots} />;
}

function Editor({ slots }: { slots: readonly { id: string; name: string; usualTime: string | null; reminderTime: string | null }[] }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const [rows, setRows] = useState<Row[]>(() => slots.map((s) => ({ key: `s${++keys}`, id: s.id, name: s.name, time: s.usualTime ?? '' })));
  const update = (key: string, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const move = (i: number, by: number) =>
    setRows((r) => {
      const next = [...r];
      const [x] = next.splice(i, 1);
      next.splice(i + by, 0, x!);
      return next;
    });
  const unnamed = rows.findIndex((r) => !r.name.trim());
  const problem = !rows.length ? 'Add at least one meal' : unnamed >= 0 ? `Meal ${unnamed + 1} needs a name` : null;
  const save = useSave(problem, async () => {
    // Slots made lazily from the defaults (ADR 0052 §6) are real only once something needed one (a meal, a reminder here): until then they are new.
    const real = new Set(engine.read('meal_slots', {}).map((r) => String(r.id)));
    const r = await guarded(() => engine.run('update_meal_slots', { slots: rows.map((x) => ({ ...(x.id && real.has(x.id) ? { id: x.id } : {}), name: x.name.trim(), usualTime: x.time || null })) }));
    if (r) router.back();
  });
  return (
    <Screen title="Meals" about="A meal you remove keeps the foods already logged in it." footer={<SaveButton save={save} />}>
      <View style={{ gap: t.space.lg }}>
        {rows.map((r, i) => {
          const slot = slots.find((x) => x.id === r.id);
          return (
          <Card key={r.key}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.sm }}>
              <FieldPair
                text={<Field label="Name" value={r.name} onChangeText={(v) => update(r.key, { name: v })} maxLength={40} error={save.tried && !r.name.trim() ? 'It needs a name' : null} />}
                time={<TimeField label="Usual time" value={r.time} onChange={(v) => update(r.key, { time: v })} start="13:00" optional />}
              />
              <IconButton glyph="trash" accessibilityLabel={`Remove ${r.name}`} disabled={rows.length === 1} onPress={() => setRows((x) => x.filter((y) => y.key !== r.key))} />
            </View>
            {slot ? (
              <MealReminderRow
                slot={slot}
                onChange={(reminderTime) => {
                  if (reminderTime) void askForNotifications();
                  void quiet(engine, 'set_meal_reminder', { mealSlotId: slot.id, reminderTime });
                }}
              />
            ) : null}
            <View style={{ flexDirection: 'row', gap: t.space.md }}>
              {i > 0 ? <TextButton label="Move up" tone="muted" onPress={() => move(i, -1)} /> : null}
              {i < rows.length - 1 ? <TextButton label="Move down" tone="muted" onPress={() => move(i, 1)} /> : null}
            </View>
          </Card>
          );
        })}
        <TextButton label="Add a meal" glyph="plus" onPress={() => setRows((r) => [...r, { key: `s${++keys}`, id: null, name: '', time: '' }])} />
      </View>
    </Screen>
  );
}
