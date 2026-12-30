import type { ReactNode } from 'react';
import type { CommandInput } from '@swole/shared';
import { guarded, undoable } from '../diet/actions';
import { atOnDay, dayInWords, useShownDay } from '../diet/days';
import { atTime, clockOf } from '../lifestyle/time';
import { EditorDrawer } from '../live/LiveForm';
import { useLiveForm } from '../live/useLiveForm';
import { useTheme } from '../../theme/ThemeProvider';
import { useSave } from '../../ui/SaveButton';
import { Drawer, useDrawer } from '../../ui/drawer/Drawer';
import { Field } from '../../ui/Field';
import { Skeleton } from '../../ui/Skeleton';
import { TimeField } from '../../ui/TimeField';
import { useUserScope } from '../../user/UserScope';
import { dayOfAt } from './hooks';

type When = { time: string; note: string };
type Common = { at: string; note: string };

/** The sheet of one body reading: a new one, or the one with `id`, once it is read. */
export function ReadingDrawer({ size, title, id, ready, children }: { size: 'xs' | 'md'; title: string; id: string | undefined; ready: boolean; children: ReactNode }) {
  const t = useTheme();
  return (
    <Drawer heightRatio={t.size.drawer[size]} over={id ? 'Change' : 'Body'} title={title}>
      {id && !ready ? <Skeleton width="100%" height={t.size.skeleton.form} /> : children}
    </Drawer>
  );
}

/**
 * One reading of the body (a weigh-in, a tape measure, body fat): what was read (`children`), when on its day, and a
 * note. A saved one is changed live like every editor, by the parts that differ, and can be deleted with Undo.
 */
export function ReadingEditor<F extends { [K in keyof F]: string | number | null }>({ root, what, called, saved, read, missing, update, create, remove, noteHint, children }: {
  root: 'body_measurements' | 'body_fat_readings';
  what: string;
  called?: string;
  saved: { value: { id: string; at: string; note: string | null }; version: string } | null;
  /** What was read, as stored. */
  read: F;
  /** Whether the number is still missing. */
  missing: (f: F) => boolean;
  update: { command: 'update_measurement' | 'update_body_fat'; /** The parts of what was read that changed, as the command takes them. */ input: (changed: Partial<F>) => object };
  create: { command: 'log_weight' | 'log_body_fat'; input: (f: F) => object };
  remove: 'delete_measurement' | 'delete_body_fat';
  noteHint?: string;
  children: (form: F, set: <K extends keyof F>(k: K, v: F[K]) => void) => ReactNode;
}) {
  const { engine } = useUserScope();
  const drawer = useDrawer();
  const shownDay = useShownDay();
  const day = saved ? dayOfAt(saved.value.at) : shownDay;
  const f = useLiveForm<F & When>({
    root,
    id: saved?.value.id ?? null,
    what,
    read: () => ({ version: saved?.version ?? null, form: { ...read, time: clockOf(saved ? saved.value.at : atOnDay(day, engine.now())), note: saved?.value.note ?? '' } }),
  });
  const save = useSave(missing(f.form) ? 'Put in a number first' : null, async () => {
    const at = atTime(day, f.form.time, saved?.value.at);
    const differs = (k: keyof (F & When)) => f.form[k] !== f.base[k];
    const changed = Object.fromEntries((Object.keys(read) as (keyof F)[]).filter(differs).map((k) => [k, f.form[k]])) as unknown as Partial<F>;
    const r = saved
      ? await guarded(() =>
          engine.run(update.command, {
            readingId: saved.value.id,
            version: f.version ?? undefined,
            ...update.input(changed),
            ...(differs('time') ? { at } : {}),
            ...(differs('note') ? { note: f.form.note } : {}),
          } satisfies Partial<Common> & { readingId: string; version?: string } as CommandInput<'update_body_fat'> & CommandInput<'update_measurement'>),
        )
      : await guarded(() => engine.run(create.command, { ...create.input(f.form), at, note: f.form.note } satisfies Common as CommandInput<'log_weight'> & CommandInput<'log_body_fat'>));
    if (r) drawer.close();
  });
  return (
    <EditorDrawer of={f} called={called} save={save} remove={saved ? () => undoable(engine, remove, { readingId: saved.value.id }, `Deleted the ${what}`) : null}>
      {children(f.form, (k, v) => f.put({ [k]: v } as unknown as Partial<F & When>))}
      <TimeField label={`Time, ${dayInWords(day)}`} value={f.form.time} onChange={(time) => f.put({ time } as Partial<F & When>)} start={f.form.time} />
      <Field label="Note" value={f.form.note} onChangeText={(note) => f.put({ note } as Partial<F & When>)} maxLength={500} placeholder={noteHint} />
    </EditorDrawer>
  );
}
