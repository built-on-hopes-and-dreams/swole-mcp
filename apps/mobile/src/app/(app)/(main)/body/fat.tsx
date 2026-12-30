import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { BODY_FAT_METHODS, type BodyFatMethod, type BodyFatReading } from '@swole/shared';
import { useAggregate } from '../../../../data/hooks';
import { guarded, undoable } from '../../../../features/diet/actions';
import { atOnDay, dayInWords, useShownDay } from '../../../../features/diet/days';
import { dayOfAt } from '../../../../features/body/hooks';
import { METHOD_LABEL } from '../../../../features/body/format';
import { atTime, clockOf } from '../../../../features/lifestyle/time';
import { useLiveForm } from '../../../../features/live/useLiveForm';
import { EditorDrawer } from '../../../../features/live/LiveForm';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useSave } from '../../../../ui/SaveButton';
import { Chip } from '../../../../ui/Chip';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { Field } from '../../../../ui/Field';
import { CellField } from '../../../../ui/CellField';
import { NumberCell } from '../../../../ui/NumberCell';
import { Skeleton } from '../../../../ui/Skeleton';
import { Label } from '../../../../ui/Text';
import { TimeField } from '../../../../ui/TimeField';
import { useUserScope } from '../../../../user/UserScope';
import { ChipWrap } from '../../../../ui/ChipWrap';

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
      over={id ? 'Change' : 'Body'}
      title="Body fat"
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
    what: 'body-fat reading',
    read: () => ({ version: saved?.version ?? null, form: {
      percent: saved ? Math.round(saved.value.fraction * 1000) / 10 : null,
      method: (saved?.value.methodId ?? 'scale') as BodyFatMethod,
      time: clockOf(saved ? saved.value.at : atOnDay(day, engine.now())),
      note: saved?.value.note ?? '',
    } }),
  });
  const problem = f.form.percent == null ? 'Put in a number first' : null;
  const save = useSave(problem, async () => {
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
  });
  return (
    <EditorDrawer of={f} called="reading" save={save} remove={saved ? () => undoable(engine, 'delete_body_fat', { readingId: saved.value.id }, 'Deleted the body-fat reading') : null}>
      <CellField label="Body fat (%)" about="Methods disagree by several points, so each is charted on its own.">
        <NumberCell si={f.form.percent ?? undefined} unit={null} fraction locked={false} label="Body fat percent" group="fat" order={0} onCommit={(v) => f.set('percent', v != null && v > 0 ? v : null)} />
      </CellField>
      <ChipWrap label="Method">
        {BODY_FAT_METHODS.map((m) => (
          <Chip key={m} label={METHOD_LABEL[m] ?? m} active={f.form.method === m} onPress={() => f.set('method', m)} />
        ))}
      </ChipWrap>
      <TimeField label={`Time, ${dayInWords(day)}`} value={f.form.time} onChange={(v) => f.set('time', v)} start={f.form.time} />
      <Field label="Note" value={f.form.note} onChangeText={(v) => f.set('note', v)} maxLength={500} />
    </EditorDrawer>
  );
}
