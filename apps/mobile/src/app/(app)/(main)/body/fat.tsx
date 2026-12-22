import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { BODY_FAT_METHODS, type BodyFatMethod, type BodyFatReading } from '@swole/shared';
import { useAggregate } from '../../../../data/hooks';
import { guarded, undoable } from '../../../../features/diet/actions';
import { atOnDay, dayTitle, useShownDay } from '../../../../features/diet/days';
import { dayOfAt } from '../../../../features/body/hooks';
import { METHOD_LABEL } from '../../../../features/body/format';
import { CLOCK_TIME, atTime, clockOf } from '../../../../features/lifestyle/time';
import { useLiveForm } from '../../../../features/live/useLiveForm';
import { useTheme } from '../../../../theme/ThemeProvider';
import { AgentEditScope } from '../../../../ui/AgentEdit';
import { PrimaryButton } from '../../../../ui/Button';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { Chip } from '../../../../ui/Chip';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { Field } from '../../../../ui/Field';
import { FieldFrame } from '../../../../ui/FieldFrame';
import { NumberCell } from '../../../../ui/NumberCell';
import { Skeleton } from '../../../../ui/Skeleton';
import { Display, Label } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Body fat (lifestyle B-3, 2.10): the value and the method it came from (scale, BIA, DEXA,
 * calipers, an estimate), since methods disagree by several points and the charts keep them apart.
 * With `id` it changes that reading, live like every editor, and can delete it with Undo.
 */
export default function BodyFatSheet() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { engine } = useUserScope();
  const t = useTheme();
  const saved = useAggregate(engine, 'body_fat_reading', id ? { id } : null, ['body_fat_readings']);
  return (
    <Drawer
      heightRatio={t.size.drawer.md}
      header={
        <View style={{ gap: t.space.xs }}>
          <Label>{id ? 'Change' : 'Body'}</Label>
          <Display size={t.type.title}>Body fat</Display>
        </View>
      }
    >
      {id && !saved ? <Skeleton width="100%" height={t.size.skeleton.form} /> : <BodyFatForm saved={saved ? { value: saved.value, version: String(saved.root.version) } : null} />}
    </Drawer>
  );
}

function BodyFatForm({ saved }: { saved: { value: BodyFatReading; version: string } | null }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const drawer = useDrawer();
  const shownDay = useShownDay();
  const day = saved ? dayOfAt(saved.value.at) : shownDay;
  const f = useLiveForm({
    root: 'body_fat_readings',
    id: saved?.value.id ?? null,
    version: saved?.version ?? null,
    seed: () => ({
      percent: saved ? Math.round(saved.value.fraction * 1000) / 10 : null,
      method: (saved?.value.methodId ?? 'scale') as BodyFatMethod,
      time: clockOf(saved ? saved.value.at : atOnDay(day, engine.now())),
      note: saved?.value.note ?? '',
    }),
  });
  const timeOk = CLOCK_TIME.test(f.form.time);
  const ok = f.form.percent != null && timeOk && (!saved || f.dirty);
  const save = async () => {
    if (!ok) return;
    const fraction = f.form.percent! / 100;
    const at = atTime(day, f.form.time, saved?.value.at);
    const r = saved
      ? await guarded(() =>
          engine.run('update_body_fat', {
            readingId: saved.value.id,
            version: f.version ?? undefined,
            ...(f.form.percent !== f.base.percent ? { fraction } : {}),
            ...(f.form.method !== f.base.method ? { method: f.form.method } : {}),
            ...(f.form.time !== f.base.time ? { at } : {}),
            ...(f.form.note !== f.base.note ? { note: f.form.note } : {}),
          }),
        )
      : await guarded(() => engine.run('log_body_fat', { fraction, method: f.form.method, at, note: f.form.note }));
    if (r) drawer.close();
  };
  return (
    <AgentEditScope editing={f.agent.editing} shown={f.agent.shown} what="body-fat reading" style={{ flex: 1, paddingHorizontal: t.space.lg, gap: t.space.md }}>
      {f.live.state.kind === 'changed' || f.live.state.kind === 'deleted' ? (
        <ChangedElsewhere
          kind={f.live.state.kind}
          what="reading"
          by={f.agent.latestBy}
          onLoad={() => {
            f.agent.replay();
            f.reload();
          }}
          onKeep={f.live.keep}
          onDiscard={() => drawer.close()}
        />
      ) : null}
      <FieldFrame label="Body fat (%)">
        <NumberCell si={f.form.percent ?? undefined} unit={null} fraction locked={false} label="Body fat percent" group="fat" order={0} onCommit={(v) => f.set('percent', v != null && v > 0 ? v : null)} />
      </FieldFrame>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Method">
        {BODY_FAT_METHODS.map((m) => (
          <Chip key={m} label={METHOD_LABEL[m] ?? m} active={f.form.method === m} onPress={() => f.set('method', m)} />
        ))}
      </View>
      <Label>Methods disagree by several points, so each is charted on its own.</Label>
      <Field label={`Time, ${dayTitle(day).toLowerCase()}`} value={f.form.time} onChangeText={(v) => f.set('time', v)} placeholder="07:30" maxLength={5} keyboardType="numbers-and-punctuation" error={timeOk ? null : 'A time like 07:30'} />
      <Field label="Note" value={f.form.note} onChangeText={(v) => f.set('note', v)} maxLength={500} />
      <PrimaryButton label="Save" disabled={!ok} onPress={() => void save()} />
      {saved ? (
        <TextButton label="Delete" tone="muted" onPress={() => drawer.close(() => void undoable(engine, 'delete_body_fat', { readingId: saved.value.id }, 'Deleted the body-fat reading'))} />
      ) : null}
    </AgentEditScope>
  );
}
