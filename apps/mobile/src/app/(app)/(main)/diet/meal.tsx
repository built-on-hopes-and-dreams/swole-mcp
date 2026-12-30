import { router, useLocalSearchParams } from 'expo-router';
import type { SavedMeal } from '@swole/shared';
import { useAggregate } from '../../../../data/hooks';
import { guarded, undoable } from '../../../../features/diet/actions';
import { useDietUnits } from '../../../../features/diet/hooks';
import { EditorPage } from '../../../../features/live/LiveForm';
import { useLiveForm } from '../../../../features/live/useLiveForm';
import { ItemsEditor, editItems, itemInputs, withoutKeys } from '../../../../features/diet/ItemsEditor';
import { useTheme } from '../../../../theme/ThemeProvider';
import { LiveMark } from '../../../../ui/AgentEdit';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { Field } from '../../../../ui/Field';
import { SaveButton, useSave } from '../../../../ui/SaveButton';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { FormGroup } from '../../../../ui/FormGroup';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Label } from '../../../../ui/Text';
import { useUserScope } from '../../../../user/UserScope';

/** A saved meal's name and foods (D-2). A live editor: an agent's change while it is open reloads or asks (ADR 0030). */
export default function SavedMealEditor() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { engine } = useUserScope();
  const meal = useAggregate(engine, 'saved_meal', id ? { id } : null, ['saved_meals', 'saved_meal_items']);
  if (id && !meal)
    return (
      <Screen title="Edit saved meal">
        <Skeleton width="100%" height={t.size.skeleton.form} />
      </Screen>
    );
  return <Editor key={id ?? 'new'} meal={meal?.value ?? null} version={meal ? String(meal.root.version) : null} />;
}

function Editor({ meal, version }: { meal: SavedMeal | null; version: string | null }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const units = useDietUnits();
  const f = useLiveForm({
    root: 'saved_meals',
    id: meal?.id ?? null,
    what: 'saved meal',
    read: () => ({ form: { name: meal?.name ?? '', items: editItems(meal?.items ?? []) }, version }),
    counts: ({ name, items }) => ({ name, items: withoutKeys(items) }),
  });
  const { name, items } = f.form;
  const problem = !name.trim() ? 'Give it a name' : !items.length ? 'Add at least one food' : null;
  const save = useSave(problem, async () => {
    const input = { name: name.trim(), items: itemInputs(engine, items) };
    const r = await guarded(() => (meal ? engine.run('update_saved_meal', { savedMealId: meal.id, version: f.version ?? undefined, ...input }) : engine.run('create_saved_meal', input)));
    if (r) router.back();
  });
  return (
    <EditorPage of={f} title={meal ? 'Edit saved meal' : 'New saved meal'} footer={<SaveButton save={save} disabled={!!meal && !f.dirty} />}>
          <LiveMark field={{ tbl: 'saved_meals', col: 'name' }}>
<FormGroup>
            <Field label="Name" value={name} onChangeText={(v) => f.set('name', v)} maxLength={80} placeholder="Usual breakfast" error={save.tried && !name.trim() ? 'Give it a name' : null} autoFocus={!meal} />
</FormGroup>
          </LiveMark>
          <LiveMark field={{ tbl: 'saved_meal_items' }}>
            <ItemsEditor engine={engine} items={items} onChange={(v) => f.set('items', v)} units={units} placeholder="Add a food: poha, chai…" />
          </LiveMark>
          {!items.length ? <Label>Add at least one food.</Label> : null}
          {meal ? (
            <NavList>
<NavRow
              title="Delete this saved meal"
              tone="danger"
              onPress={() => {
                router.back();
                void undoable(engine, 'delete_saved_meal', { savedMealId: meal.id }, `Deleted ${meal.name}`);
              }}
            />
</NavList>
          ) : null}
    </EditorPage>
  );
}
