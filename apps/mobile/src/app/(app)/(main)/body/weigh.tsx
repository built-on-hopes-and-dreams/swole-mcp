import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { UNITS, latestQuery, weighInOf, type WeighIn } from '@swole/shared';
import { useAggregate, useLocal } from '../../../../data/hooks';
import { guarded, undoable } from '../../../../features/diet/actions';
import { atOnDay, dayInWords, useShownDay } from '../../../../features/diet/days';
import { useHideNumbers } from '../../../../features/diet/hooks';
import { dayOfAt } from '../../../../features/body/hooks';
import { weightText } from '../../../../features/body/format';
import { atTime, clockOf } from '../../../../features/lifestyle/time';
import { useLiveForm } from '../../../../features/live/useLiveForm';
import { useProfile } from '../../../../features/profile/data';
import { useClock } from '../../../../lib/clock';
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
import { TimeField } from '../../../../ui/TimeField';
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
  const saved = useAggregate(engine, 'body_measurement', id ? { id } : null, ['body_measurements']);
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
      {id && !saved ? <Skeleton width="100%" height={t.size.skeleton.form} /> : <WeighInForm saved={saved ? { value: weighInOf(saved.value), version: String(saved.root.version) } : null} />}
    </Drawer>
  );
}

function WeighInForm({ saved }: { saved: { value: WeighIn; version: string } | null }) {
  const clock = useClock();
  const t = useTheme();
  const { engine } = useUserScope();
  const drawer = useDrawer();
  const { units } = useProfile();
  const hide = useHideNumbers();
  const shownDay = useShownDay();
  const day = saved ? dayOfAt(saved.value.at) : shownDay;
  // The last weigh-in before this one, beside the keypad (B-1 "last value").
  const last = useLocal(engine, ['body_measurements'], () => engine.aggregates('body_measurement', latestQuery('weight').where, latestQuery('weight').order, { limit: 2 }).map((w) => weighInOf(w.value)).find((w) => w.id !== saved?.value.id) ?? null, [saved?.value.id]);
  const f = useLiveForm({
    root: 'body_measurements',
    id: saved?.value.id ?? null,
    version: saved?.version ?? null,
    seed: () => ({ massKg: saved?.value.massKg ?? null, time: clockOf(saved ? saved.value.at : atOnDay(day, engine.now())), note: saved?.value.note ?? '' }),
  });
  const ok = f.form.massKg != null && (!saved || f.dirty);
  const save = async () => {
    if (!ok) return;
    const at = atTime(day, f.form.time, saved?.value.at);
    const r = saved
      ? await guarded(() =>
          engine.run('update_measurement', {
            readingId: saved.value.id,
            version: f.version ?? undefined,
            ...(f.form.massKg !== f.base.massKg ? { value: f.form.massKg! } : {}),
            ...(f.form.time !== f.base.time ? { at } : {}),
            ...(f.form.note !== f.base.note ? { note: f.form.note } : {}),
          }),
        )
      : await guarded(() => engine.run('log_weight', { massKg: f.form.massKg!, at, method: 'manual', note: f.form.note }));
    if (r) drawer.close();
  };
  return (
    <AgentEditScope editing={f.agent.editing} shown={f.agent.shown} what="weigh-in" style={{ flexGrow: 1, paddingHorizontal: t.space.lg, gap: t.space.md }}>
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
      <Label>{last ? `Last: ${weightText(units, last.massKg, hide)}, ${dayInWords(dayOfAt(last.at))} at ${clock(clockOf(last.at))}` : 'Your first weigh-in.'}</Label>
      <TimeField label={`Time, ${dayInWords(day)}`} value={f.form.time} onChange={(v) => f.set('time', v)} start={f.form.time} />
      <Field label="Note" value={f.form.note} onChangeText={(v) => f.set('note', v)} maxLength={500} placeholder="After a salty dinner, new scale…" />
      <PrimaryButton label="Save" disabled={!ok} onPress={() => void save()} />
      {saved ? (
        <TextButton label="Delete" tone="muted" onPress={() => drawer.close(() => void undoable(engine, 'delete_measurement', { readingId: saved.value.id }, 'Deleted the weigh-in'))} />
      ) : null}
    </AgentEditScope>
  );
}
