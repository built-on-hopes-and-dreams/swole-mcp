import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DailyStack } from '@swole/shared';
import { useAggregate, useLiveDraft } from '../../../../data/hooks';
import { useLiveMarkView } from '../../../../data/useMarks';
import { guarded, undoable } from '../../../../features/diet/actions';
import { useShownDay } from '../../../../features/diet/days';
import { useDietUnits, useFoodDay } from '../../../../features/diet/hooks';
import { ItemsEditor, editItems, itemInputs, type EditItem } from '../../../../features/diet/ItemsEditor';
import { useTheme } from '../../../../theme/ThemeProvider';
import { AgentEditScope, LiveMark } from '../../../../ui/AgentEdit';
import { PrimaryButton } from '../../../../ui/Button';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { Chip } from '../../../../ui/Chip';
import { Field } from '../../../../ui/Field';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { Kicker, Label } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { useUserScope } from '../../../../user/UserScope';

import { CLOCK_TIME as TIME } from '../../../../features/lifestyle/time';

/** A daily stack (D-11): name, items, the meal and time it is logged at, and whether it logs itself each day. Live. */
export default function StackEditor() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { engine } = useUserScope();
  const stack = useAggregate(engine, 'daily_stack', id ? { id } : null, ['daily_stacks', 'daily_stack_items']);
  if (id && !stack)
    return (
      <Screen>
        <PageHeader eyebrow="Daily stack" title="Edit" />
        <Skeleton width="100%" height={t.size.skeleton.form} />
      </Screen>
    );
  return <Editor key={id ?? 'new'} stack={stack?.value ?? null} version={stack ? String(stack.root.version) : null} />;
}

function Editor({ stack, version }: { stack: DailyStack | null; version: string | null }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { engine, marks } = useUserScope();
  const units = useDietUnits();
  const slots = useFoodDay(useShownDay()).data?.mealSlots ?? [];
  const seedOf = () => ({ form: { name: stack?.name ?? '', items: editItems(stack?.items ?? []), slot: stack?.mealSlotId ?? null, time: stack?.localTime ?? '', auto: stack?.autoLog ?? false }, version });
  const [seed, setSeed] = useState(seedOf);
  const [form, setForm] = useState(seed.form);
  const strip = (f: typeof form) => ({ ...f, items: f.items.map(({ key: _k, ...x }) => x) });
  const dirty = JSON.stringify(strip(form)) !== JSON.stringify(strip(seed.form));
  const reload = () => {
    const next = seedOf();
    setSeed(next);
    setForm(next.form);
  };
  const live = useLiveDraft(engine, { root: 'daily_stacks', key: stack ? { id: stack.id } : null, base: seed.version, dirty, reload });
  const agent = useLiveMarkView(marks, 'daily_stacks', stack?.id ?? null, dirty);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const slot = form.slot ?? slots[0]?.id ?? null;
  const timeOk = !form.time || TIME.test(form.time);
  const ok = form.name.trim().length > 0 && form.items.length > 0 && !!slot && timeOk;
  const saving = useRef(false);
  const save = async () => {
    if (!ok || saving.current) return;
    saving.current = true;
    const input = { name: form.name.trim(), items: itemInputs(engine, form.items as EditItem[]), mealSlotId: slot!, localTime: form.time || null, autoLog: form.auto };
    const r = await guarded(() => (stack ? engine.run('update_stack', { stackId: stack.id, version: seed.version ?? undefined, ...input }) : engine.run('create_stack', input))).finally(() => (saving.current = false));
    if (r) router.back();
  };
  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="stack" inset={insets.top} style={{ flex: 1 }}>
      <Screen footer={<PrimaryButton label="Save" disabled={!dirty || !ok} onPress={() => void save()} />}>
        <PageHeader eyebrow="Daily stack" title={stack ? 'Edit' : 'New'} sub="Logged with one tap, or by itself each day." />
        <View style={{ gap: t.space.lg }}>
          {live.state.kind === 'changed' || live.state.kind === 'deleted' ? (
            <ChangedElsewhere
              kind={live.state.kind}
              what="stack"
              by={agent.latestBy}
              onLoad={() => {
                agent.replay();
                reload();
              }}
              onKeep={live.keep}
              onDiscard={() => router.back()}
            />
          ) : null}
          <LiveMark field={{ tbl: 'daily_stacks' }} style={{ gap: t.space.md }}>
            <Field label="Name" value={form.name} onChangeText={(v) => set('name', v)} maxLength={80} placeholder="Morning supplements" autoFocus={!stack} />
            <Kicker>Logged in</Kicker>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Meal">
              {slots.map((s) => (
                <Chip key={s.id} label={s.name} active={slot === s.id} onPress={() => set('slot', s.id)} />
              ))}
            </View>
            <Field label="At (optional)" value={form.time} onChangeText={(v) => set('time', v)} placeholder="07:30" maxLength={5} keyboardType="numbers-and-punctuation" error={timeOk ? null : 'A time like 07:30'} />
            <ToggleRow label="Log it by itself each day" detail="It shows on the day with the others; delete it there on a day you skip." checked={form.auto} onToggle={() => set('auto', !form.auto)} />
          </LiveMark>
          <LiveMark field={{ tbl: 'daily_stack_items' }}>
            <ItemsEditor engine={engine} items={form.items} onChange={(items) => set('items', items)} units={units} placeholder="Add: creatine, B12, chai…" />
          </LiveMark>
          {!form.items.length ? <Label>Add at least one item.</Label> : null}
          {stack ? (
            <TextButton
              label="Delete this stack"
              tone="muted"
              onPress={() => {
                router.back();
                void undoable(engine, 'delete_stack', { stackId: stack.id }, `Deleted ${stack.name}`);
              }}
            />
          ) : null}
        </View>
      </Screen>
    </AgentEditScope>
  );
}
