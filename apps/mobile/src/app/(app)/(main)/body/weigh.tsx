import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { UNITS, measurementUnit, type BodyMeasurement } from '@swole/shared';
import { useAggregate, useLocal } from '../../../../data/hooks';
import { guarded, undoable } from '../../../../features/diet/actions';
import { atOnDay, dayInWords, useShownDay } from '../../../../features/diet/days';
import { useHideNumbers } from '../../../../features/diet/hooks';
import { dayOfAt } from '../../../../features/body/hooks';
import { measurementText, siteLabel } from '../../../../features/body/format';
import { atTime, clockOf } from '../../../../features/lifestyle/time';
import { useLiveForm } from '../../../../features/live/useLiveForm';
import { useProfile } from '../../../../features/profile/data';
import { useClock } from '../../../../lib/clock';
import { useTheme } from '../../../../theme/ThemeProvider';
import { SaveButton, useSave } from '../../../../ui/SaveButton';
import { AgentEditScope } from '../../../../ui/AgentEdit';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { Field } from '../../../../ui/Field';
import { CellField } from '../../../../ui/CellField';
import { NumberCell } from '../../../../ui/NumberCell';
import { Skeleton } from '../../../../ui/Skeleton';
import { Display, Label } from '../../../../ui/Text';
import { TimeField } from '../../../../ui/TimeField';
import { TextButton } from '../../../../ui/TextButton';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Weigh in (lifestyle B-1, 2.10): the keypad with the last value beside it, the time and a note, in a
 * few taps, any number of times a day. With `id` it changes that weigh-in (live: an agent's change
 * while it is open reloads it, or asks when there are unsaved changes) and can delete it with Undo. An
 * `id` of a height or a tape reading opens the same way: every measurement is corrected here (ADR 0073).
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
          <Display size={t.type.title}>{!id ? 'Weigh in' : saved ? nameOf(saved.value) : ' '}</Display>
        </View>
      }
    >
      {id && !saved ? <Skeleton width="100%" height={t.size.skeleton.form} /> : <ReadingForm saved={saved ? { value: saved.value, version: String(saved.root.version) } : null} />}
    </Drawer>
  );
}

const WEIGHT = { kind: 'weight', side: 'none', pose: 'none' } as const;
/** What a saved reading is called. */
const nameOf = (m: Pick<BodyMeasurement, 'kind' | 'side' | 'pose'>) => (m.kind === 'weight' ? 'Weigh-in' : siteLabel(m));

function ReadingForm({ saved }: { saved: { value: BodyMeasurement; version: string } | null }) {
  const clock = useClock();
  const t = useTheme();
  const { engine } = useUserScope();
  const drawer = useDrawer();
  const { units } = useProfile();
  const hide = useHideNumbers();
  const shownDay = useShownDay();
  const day = saved ? dayOfAt(saved.value.at) : shownDay;
  const { kind, side, pose } = saved?.value ?? WEIGHT;
  const unit = measurementUnit(kind, units);
  const what = saved && kind !== 'weight' ? 'measurement' : 'weigh-in';
  // The newest other reading of the same thing, beside the keypad (B-1 "last value").
  const last = useLocal(engine, ['body_measurements'], () => engine.aggregates('body_measurement', { kind_id: kind, side, pose }, [['at', 'desc'], ['id', 'desc']], { limit: 2 }).map((m) => m.value).find((m) => m.id !== saved?.value.id) ?? null, [saved?.value.id, kind, side, pose]);
  const f = useLiveForm({
    root: 'body_measurements',
    id: saved?.value.id ?? null,
    version: saved?.version ?? null,
    seed: () => ({ value: saved?.value.value ?? null, time: clockOf(saved ? saved.value.at : atOnDay(day, engine.now())), note: saved?.value.note ?? '' }),
  });
  const problem = f.form.value == null ? 'Put in a number first' : null;
  const save = useSave(problem, async () => {
    const at = atTime(day, f.form.time, saved?.value.at);
    const r = saved
      ? await guarded(() =>
          engine.run('update_measurement', {
            readingId: saved.value.id,
            version: f.version ?? undefined,
            ...(f.form.value !== f.base.value ? { value: f.form.value! } : {}),
            ...(f.form.time !== f.base.time ? { at } : {}),
            ...(f.form.note !== f.base.note ? { note: f.form.note } : {}),
          }),
        )
      : await guarded(() => engine.run('log_weight', { massKg: f.form.value!, at, method: 'manual', note: f.form.note }));
    if (r) drawer.close();
  });
  return (
    <AgentEditScope editing={f.agent.editing} shown={f.agent.shown} what={what} style={{ flexGrow: 1, paddingHorizontal: t.space.lg, gap: t.space.md }}>
      {f.live.state.kind === 'changed' || f.live.state.kind === 'deleted' ? (
        <ChangedElsewhere
          kind={f.live.state.kind}
          what={what}
          by={f.agent.latestBy}
          onLoad={() => {
            f.agent.replay();
            f.reload();
          }}
          onKeep={f.live.keep}
          onDiscard={() => drawer.close()}
        />
      ) : null}
      <CellField label={`${siteLabel({ kind, side, pose })} (${UNITS[unit].symbol})`}>
        <NumberCell si={f.form.value ?? undefined} unit={unit} locked={false} label={siteLabel({ kind, side, pose })} group="weigh" order={0} onCommit={(si) => f.set('value', si != null && si > 0 ? si : null)} />
      </CellField>
      <Label>{last ? `Last: ${measurementText(units, kind, last.value, hide)}, ${dayInWords(dayOfAt(last.at))} at ${clock(clockOf(last.at))}` : saved ? ' ' : 'Your first weigh-in.'}</Label>
      <TimeField label={`Time, ${dayInWords(day)}`} value={f.form.time} onChange={(v) => f.set('time', v)} start={f.form.time} />
      <Field label="Note" value={f.form.note} onChangeText={(v) => f.set('note', v)} maxLength={500} placeholder={kind === 'weight' ? 'After a salty dinner, new scale…' : undefined} />
      <SaveButton save={save} disabled={!!saved && !f.dirty} />
      {saved ? (
        <TextButton label="Delete" tone="muted" onPress={() => drawer.close(() => void undoable(engine, 'delete_measurement', { readingId: saved.value.id }, `Deleted the ${what}`))} />
      ) : null}
    </AgentEditScope>
  );
}
