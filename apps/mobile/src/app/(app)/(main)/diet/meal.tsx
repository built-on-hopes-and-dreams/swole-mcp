import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SavedMeal } from '@swole/shared';
import { useAggregate, useLiveDraft } from '../../../../data/hooks';
import { useLiveMarkView } from '../../../../data/useMarks';
import { guarded, undoable } from '../../../../features/diet/actions';
import { useDietUnits } from '../../../../features/diet/hooks';
import { ItemsEditor, editItems, itemInputs, type EditItem } from '../../../../features/diet/ItemsEditor';
import { useTheme } from '../../../../theme/ThemeProvider';
import { AgentEditScope, LiveMark } from '../../../../ui/AgentEdit';
import { PrimaryButton } from '../../../../ui/Button';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { Field } from '../../../../ui/Field';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { Label } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { useUserScope } from '../../../../user/UserScope';

/** A saved meal's name and foods (D-2). A live editor: an agent's change while it is open reloads or asks (ADR 0030). */
export default function SavedMealEditor() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { engine } = useUserScope();
  const meal = useAggregate(engine, 'saved_meal', id ? { id } : null, ['saved_meals', 'saved_meal_items']);
  if (id && !meal)
    return (
      <Screen>
        <PageHeader eyebrow="Saved meal" title="Edit" />
        <Skeleton width="100%" height={t.size.skeleton.form} />
      </Screen>
    );
  return <Editor key={id ?? 'new'} meal={meal?.value ?? null} version={meal ? String(meal.root.version) : null} />;
}

function Editor({ meal, version }: { meal: SavedMeal | null; version: string | null }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { engine, marks } = useUserScope();
  const units = useDietUnits();
  const seedOf = () => ({ form: { name: meal?.name ?? '', items: editItems(meal?.items ?? []) }, version });
  const [seed, setSeed] = useState(seedOf);
  const [name, setName] = useState(seed.form.name);
  const [items, setItems] = useState<EditItem[]>(seed.form.items);
  const strip = (xs: readonly EditItem[]) => xs.map(({ key: _k, ...x }) => x);
  const dirty = name !== seed.form.name || JSON.stringify(strip(items)) !== JSON.stringify(strip(seed.form.items));
  const reload = () => {
    const next = seedOf();
    setSeed(next);
    setName(next.form.name);
    setItems(next.form.items);
  };
  const live = useLiveDraft(engine, { root: 'saved_meals', key: meal ? { id: meal.id } : null, base: seed.version, dirty, reload });
  const agent = useLiveMarkView(marks, 'saved_meals', meal?.id ?? null, dirty);
  const ok = name.trim().length > 0 && items.length > 0;
  const saving = useRef(false);
  const save = async () => {
    if (!ok || saving.current) return;
    saving.current = true;
    const input = { name: name.trim(), items: itemInputs(engine, items) };
    const r = await guarded(() => (meal ? engine.run('update_saved_meal', { savedMealId: meal.id, version: seed.version ?? undefined, ...input }) : engine.run('create_saved_meal', input))).finally(() => (saving.current = false));
    if (r) router.back();
  };
  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="saved meal" inset={insets.top} style={{ flex: 1 }}>
      <Screen footer={<PrimaryButton label="Save" disabled={!dirty || !ok} onPress={() => void save()} />}>
        <PageHeader eyebrow="Saved meal" title={meal ? 'Edit' : 'New'} about="Logged in one tap from Log food." />
        <View style={{ gap: t.space.lg }}>
          {live.state.kind === 'changed' || live.state.kind === 'deleted' ? (
            <ChangedElsewhere
              kind={live.state.kind}
              what="saved meal"
              by={agent.latestBy}
              onLoad={() => {
                agent.replay();
                reload();
              }}
              onKeep={live.keep}
              onDiscard={() => router.back()}
            />
          ) : null}
          <LiveMark field={{ tbl: 'saved_meals', col: 'name' }}>
            <Field label="Name" value={name} onChangeText={setName} maxLength={80} placeholder="Usual breakfast" autoFocus={!meal} />
          </LiveMark>
          <LiveMark field={{ tbl: 'saved_meal_items' }}>
            <ItemsEditor engine={engine} items={items} onChange={setItems} units={units} placeholder="Add a food: poha, chai…" />
          </LiveMark>
          {!items.length ? <Label>Add at least one food.</Label> : null}
          {meal ? (
            <TextButton
              label="Delete this saved meal"
              tone="muted"
              onPress={() => {
                router.back();
                void undoable(engine, 'delete_saved_meal', { savedMealId: meal.id }, `Deleted ${meal.name}`);
              }}
            />
          ) : null}
        </View>
      </Screen>
    </AgentEditScope>
  );
}
