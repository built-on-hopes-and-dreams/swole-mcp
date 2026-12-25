import { router } from 'expo-router';
import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { guarded } from '../../../../features/diet/actions';
import { today } from '../../../../features/diet/days';
import { useFoodDay } from '../../../../features/diet/hooks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { Field } from '../../../../ui/Field';
import { IconButton } from '../../../../ui/IconButton';
import { PageHeader } from '../../../../ui/PageHeader';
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
 * goes in the slot nearest its time.
 */
export default function MealSlots() {
  const t = useTheme();
  const day = useFoodDay(today()).data;
  if (!day)
    return (
      <Screen>
        <PageHeader eyebrow="Lifestyle" title="Meal slots" />
        <Skeleton width="100%" height={t.size.skeleton.sheet} />
      </Screen>
    );
  return <Editor slots={day.mealSlots} />;
}

function Editor({ slots }: { slots: readonly { id: string; name: string; usualTime: string | null }[] }) {
  const t = useTheme();
  const { engine } = useUserScope();
  // Slots made lazily from the defaults (ADR 0052 §6) are real only once a day needed one: until then they are new here.
  const real = new Set(engine.read('meal_slots', {}).map((r) => String(r.id)));
  const [rows, setRows] = useState<Row[]>(() => slots.map((s) => ({ key: `s${++keys}`, id: real.has(s.id) ? s.id : null, name: s.name, time: s.usualTime ?? '' })));
  const update = (key: string, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const move = (i: number, by: number) =>
    setRows((r) => {
      const next = [...r];
      const [x] = next.splice(i, 1);
      next.splice(i + by, 0, x!);
      return next;
    });
  const ok = rows.length > 0 && rows.every((r) => r.name.trim());
  const save = async () => {
    if (!ok) return;
    const r = await guarded(() => engine.run('update_meal_slots', { slots: rows.map((x) => ({ ...(x.id ? { id: x.id } : {}), name: x.name.trim(), usualTime: x.time || null })) }));
    if (r) router.back();
  };
  const { fontScale } = useWindowDimensions();
  return (
    <Screen footer={<PrimaryButton label="Save" disabled={!ok} onPress={() => void save()} />}>
      <PageHeader eyebrow="Lifestyle" title="Meal slots" about="The meals your day is split into, in order, with their usual times. A meal you remove keeps the foods already logged in it." />
      <View style={{ gap: t.space.lg }}>
        {rows.map((r, i) => (
          <View key={r.key} style={{ gap: t.space.sm, paddingBottom: t.space.md, borderBottomWidth: t.effects.hairline, borderColor: t.colors.line }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.sm }}>
              {/* Side by side while a time still fits its box at the phone's text size, else one under the other. */}
              <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
                <View style={{ flexGrow: 1, flexBasis: 84 * fontScale }}>
                  <Field label="Name" value={r.name} onChangeText={(v) => update(r.key, { name: v })} maxLength={40} />
                </View>
                <View style={{ flexGrow: 1, flexBasis: 54 + 58 * fontScale }}>
                  <TimeField label="Usual time" value={r.time} onChange={(v) => update(r.key, { time: v })} start="13:00" optional />
                </View>
              </View>
              <IconButton glyph="trash" accessibilityLabel={`Remove ${r.name}`} disabled={rows.length === 1} onPress={() => setRows((x) => x.filter((y) => y.key !== r.key))} />
            </View>
            <View style={{ flexDirection: 'row', gap: t.space.md }}>
              {i > 0 ? <TextButton label="Move up" tone="muted" onPress={() => move(i, -1)} /> : null}
              {i < rows.length - 1 ? <TextButton label="Move down" tone="muted" onPress={() => move(i, 1)} /> : null}
            </View>
          </View>
        ))}
        <TextButton label="Add a meal" glyph="plus" onPress={() => setRows((r) => [...r, { key: `s${++keys}`, id: null, name: '', time: '' }])} />
      </View>
    </Screen>
  );
}
