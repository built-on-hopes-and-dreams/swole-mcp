import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { UNITS, type WeighIn } from '@swole/shared';
import { useAggregate, useLocal } from '../../../../data/hooks';
import { guarded, undoable } from '../../../../features/diet/actions';
import { atOnDay, dayTitle, useShownDay } from '../../../../features/diet/days';
import { useHideNumbers } from '../../../../features/diet/hooks';
import { dayOfAt } from '../../../../features/body/hooks';
import { weightText } from '../../../../features/body/format';
import { CLOCK_TIME, atTime, clockOf } from '../../../../features/lifestyle/time';
import { useLiveForm } from '../../../../features/live/useLiveForm';
import { useProfile } from '../../../../features/profile/data';
import { useTheme } from '../../../../theme/ThemeProvider';
import { AgentEditScope } from '../../../../ui/AgentEdit';
import { PrimaryButton } from '../../../../ui/Button';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { Field } from '../../../../ui/Field';
import { FieldFrame } from '../../../../ui/FieldFrame';
import { NumberCell } from '../../../../ui/NumberCell';
import { Skeleton } from '../../../../ui/Skeleton';
import { Display, Label } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Weigh in (lifestyle B-1, 2.10): the keypad with the last value beside it, the time and a note, in a
 * few taps, any number of times a day. With `id` it changes that weigh-in (live: an agent's change
 * while it is open reloads it, or asks when there are unsaved changes) and can delete it with Undo.
 */
export default function WeighInSheet() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { engine } = useUserScope();
  const t = useTheme();
  const saved = useAggregate(engine, 'weigh_in', id ? { id } : null, ['weigh_ins']);
  return (
    <Drawer
      heightRatio={t.size.drawer.xs}
      header={
        <View style={{ gap: t.space.xs }}>
          <Label>{id ? 'Change' : 'Body'}</Label>
          <Display size={t.type.title}>{id ? 'Weigh-in' : 'Weigh in'}</Display>
        </View>
      }
    >
      {id && !saved ? <Skeleton width="100%" height={t.size.skeleton.form} /> : <WeighInForm saved={saved ? { value: saved.value, version: String(saved.root.version) } : null} />}
    </Drawer>
  );
}

function WeighInForm({ saved }: { saved: { value: WeighIn; version: string } | null }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const drawer = useDrawer();
  const { units } = useProfile();
  const hide = useHideNumbers();
  const shownDay = useShownDay();
  const day = saved ? dayOfAt(saved.value.at) : shownDay;
  // The last weigh-in before this one, beside the keypad (B-1 "last value").
  const last = useLocal(engine, ['weigh_ins'], () => engine.aggregates('weigh_in', {}, [['at', 'desc']], { limit: 2 }).map((w) => w.value).find((w) => w.id !== saved?.value.id) ?? null, [saved?.value.id]);
  const f = useLiveForm({
    root: 'weigh_ins',
    id: saved?.value.id ?? null,
    version: saved?.version ?? null,
    seed: () => ({ massKg: saved?.value.massKg ?? null, time: clockOf(saved ? saved.value.at : atOnDay(day, engine.now())), note: saved?.value.note ?? '' }),
  });
  const timeOk = CLOCK_TIME.test(f.form.time);
  const ok = f.form.massKg != null && timeOk && (!saved || f.dirty);
  const save = async () => {
    if (!ok) return;
    const at = atTime(day, f.form.time, saved?.value.at);
    const r = saved
      ? await guarded(() =>
          engine.run('update_weigh_in', {
            weighInId: saved.value.id,
            version: f.version ?? undefined,
            ...(f.form.massKg !== f.base.massKg ? { massKg: f.form.massKg! } : {}),
            ...(f.form.time !== f.base.time ? { at } : {}),
            ...(f.form.note !== f.base.note ? { note: f.form.note } : {}),
          }),
        )
      : await guarded(() => engine.run('log_weight', { massKg: f.form.massKg!, at, method: 'manual', note: f.form.note }));
    if (r) drawer.close();
  };
  return (
    <AgentEditScope editing={f.agent.editing} shown={f.agent.shown} what="weigh-in" style={{ flex: 1, paddingHorizontal: t.space.lg, gap: t.space.md }}>
      {f.live.state.kind === 'changed' || f.live.state.kind === 'deleted' ? (
        <ChangedElsewhere
          kind={f.live.state.kind}
          what="weigh-in"
          by={f.agent.latestBy}
          onLoad={() => {
            f.agent.replay();
            f.reload();
          }}
          onKeep={f.live.keep}
          onDiscard={() => drawer.close()}
        />
      ) : null}
      <FieldFrame label={`Weight (${UNITS[units.body_mass].symbol})`}>
        <NumberCell si={f.form.massKg ?? undefined} unit={units.body_mass} locked={false} label="Weight" group="weigh" order={0} onCommit={(si) => f.set('massKg', si != null && si > 0 ? si : null)} />
      </FieldFrame>
      <Label>{last ? `Last: ${weightText(units, last.massKg, hide)}, ${dayTitle(dayOfAt(last.at)).toLowerCase()} at ${clockOf(last.at)}` : 'Your first weigh-in.'}</Label>
      <Field label={`Time, ${dayTitle(day).toLowerCase()}`} value={f.form.time} onChangeText={(v) => f.set('time', v)} placeholder="07:30" maxLength={5} keyboardType="numbers-and-punctuation" error={timeOk ? null : 'A time like 07:30'} />
      <Field label="Note" value={f.form.note} onChangeText={(v) => f.set('note', v)} maxLength={500} placeholder="After a salty dinner, new scale…" />
      <PrimaryButton label="Save" disabled={!ok} onPress={() => void save()} />
      {saved ? (
        <TextButton label="Delete" tone="muted" onPress={() => drawer.close(() => void undoable(engine, 'delete_weigh_in', { weighInId: saved.value.id }, 'Deleted the weigh-in'))} />
      ) : null}
    </AgentEditScope>
  );
}
