import { router, useLocalSearchParams } from 'expo-router';
import { useRef } from 'react';
import type { DailyStack } from '@swole/shared';
import { useAggregate } from '../../../../data/hooks';
import { guarded, undoable } from '../../../../features/diet/actions';
import { useShownDay } from '../../../../features/diet/days';
import { useDietUnits, useFoodDay } from '../../../../features/diet/hooks';
import { EditorPage } from '../../../../features/live/LiveForm';
import { useLiveForm } from '../../../../features/live/useLiveForm';
import { ItemsEditor, editItems, itemInputs, withoutKeys, type EditItem } from '../../../../features/diet/ItemsEditor';
import { useTheme } from '../../../../theme/ThemeProvider';
import { LiveMark } from '../../../../ui/AgentEdit';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { Field } from '../../../../ui/Field';
import { SaveButton, useSave } from '../../../../ui/SaveButton';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { FormGroup } from '../../../../ui/FormGroup';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { SelectField } from '../../../../ui/SelectField';
import { Label } from '../../../../ui/Text';
import { TimeField } from '../../../../ui/TimeField';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { useUserScope } from '../../../../user/UserScope';


/** A daily stack (D-11): name, items, the meal and time it is logged at, and whether it logs itself each day. Live. */
export default function StackEditor() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { engine } = useUserScope();
  const stack = useAggregate(engine, 'daily_stack', id ? { id } : null, ['daily_stacks', 'daily_stack_items']);
  if (id && !stack)
    return (
      <Screen title="Edit daily stack">
        <Skeleton width="100%" height={t.size.skeleton.form} />
      </Screen>
    );
  return <Editor key={id ?? 'new'} stack={stack?.value ?? null} version={stack ? String(stack.root.version) : null} />;
}

function Editor({ stack, version }: { stack: DailyStack | null; version: string | null }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const units = useDietUnits();
  const slots = useFoodDay(useShownDay()).data?.mealSlots ?? [];
  const f = useLiveForm({
    root: 'daily_stacks',
    id: stack?.id ?? null,
    what: 'stack',
    read: () => ({ form: { name: stack?.name ?? '', items: editItems(stack?.items ?? []), slot: stack?.mealSlotId ?? null, time: stack?.localTime ?? '', auto: stack?.autoLog ?? false }, version }),
    counts: (x) => ({ ...x, items: withoutKeys(x.items) }),
  });
  const { form, set } = f;
  const slot = form.slot ?? slots[0]?.id ?? null;
  const problem = !form.name.trim() ? 'Give it a name' : !form.items.length ? 'Add at least one food' : !slot ? 'Pick a meal' : null;
  const save = useSave(problem, async () => {
    const input = { name: form.name.trim(), items: itemInputs(engine, form.items as EditItem[]), mealSlotId: slot!, localTime: form.time || null, autoLog: form.auto };
    const r = await guarded(() => (stack ? engine.run('update_stack', { stackId: stack.id, version: f.version ?? undefined, ...input }) : engine.run('create_stack', input)));
    if (r) router.back();
  });
  return (
    <EditorPage of={f} title={stack ? 'Edit daily stack' : 'New daily stack'} footer={<SaveButton save={save} disabled={!!stack && !f.dirty} />}>
          <LiveMark field={{ tbl: 'daily_stacks' }}>
<FormGroup>
            <Field label="Name" value={form.name} onChangeText={(v) => set('name', v)} maxLength={80} placeholder="Morning supplements" error={save.tried && !form.name.trim() ? 'Give it a name' : null} autoFocus={!stack} />
            <SelectField label="Meal" value={slot ?? ''} options={slots.map((s) => ({ value: s.id, label: s.name }))} onChange={(v) => set('slot', v)} />
            <TimeField label="At (optional)" value={form.time} onChange={(v) => set('time', v)} start={slots.find((s) => s.id === slot)?.usualTime ?? '08:00'} optional />
            <ToggleRow label="Log it by itself each day" checked={form.auto} onToggle={() => set('auto', !form.auto)} />
</FormGroup>
          </LiveMark>
          <LiveMark field={{ tbl: 'daily_stack_items' }}>
            <ItemsEditor engine={engine} items={form.items} onChange={(items) => set('items', items)} units={units} placeholder="Add: creatine, B12, chai…" />
          </LiveMark>
          {!form.items.length ? <Label>Add at least one item.</Label> : null}
          {stack ? (
            <NavList>
<NavRow
              title="Delete this stack"
              tone="danger"
              onPress={() => {
                router.back();
                void undoable(engine, 'delete_stack', { stackId: stack.id }, `Deleted ${stack.name}`);
              }}
            />
</NavList>
          ) : null}
    </EditorPage>
  );
}
