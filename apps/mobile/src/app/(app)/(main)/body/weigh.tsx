import { useLocalSearchParams } from 'expo-router';
import { UNITS, measurementUnit, type BodyMeasurement } from '@swole/shared';
import { useAggregate, useLocal } from '../../../../data/hooks';
import { dayInWords } from '../../../../features/diet/days';
import { useHideNumbers } from '../../../../features/diet/hooks';
import { dayOfAt } from '../../../../features/body/hooks';
import { measurementText, siteLabel } from '../../../../features/body/format';
import { ReadingDrawer, ReadingEditor } from '../../../../features/body/ReadingEditor';
import { clockOf } from '../../../../features/lifestyle/time';
import { useProfile } from '../../../../features/profile/data';
import { useClock } from '../../../../lib/clock';
import { CellField } from '../../../../ui/CellField';
import { NumberCell } from '../../../../ui/NumberCell';
import { Label } from '../../../../ui/Text';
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
  const saved = useAggregate(engine, 'body_measurement', id ? { id } : null, ['body_measurements']);
  return (
    <ReadingDrawer size="xs" title={!id ? 'Weigh in' : saved ? nameOf(saved.value) : ' '} id={id} ready={!!saved}>
      <ReadingForm saved={saved ? { value: saved.value, version: String(saved.root.version) } : null} />
    </ReadingDrawer>
  );
}

const WEIGHT = { kind: 'weight', side: 'none', pose: 'none' } as const;
/** What a saved reading is called. */
const nameOf = (m: Pick<BodyMeasurement, 'kind' | 'side' | 'pose'>) => (m.kind === 'weight' ? 'Weigh-in' : siteLabel(m));

function ReadingForm({ saved }: { saved: { value: BodyMeasurement; version: string } | null }) {
  const clock = useClock();
  const { engine } = useUserScope();
  const { units } = useProfile();
  const hide = useHideNumbers();
  const { kind, side, pose } = saved?.value ?? WEIGHT;
  const unit = measurementUnit(kind, units);
  const name = siteLabel({ kind, side, pose });
  // The newest other reading of the same thing, beside the keypad (B-1 "last value").
  const last = useLocal(engine, ['body_measurements'], () => engine.aggregates('body_measurement', { kind_id: kind, side, pose }, [['at', 'desc'], ['id', 'desc']], { limit: 2 }).map((m) => m.value).find((m) => m.id !== saved?.value.id) ?? null, [saved?.value.id, kind, side, pose]);
  return (
    <ReadingEditor
      root="body_measurements"
      what={saved && kind !== 'weight' ? 'measurement' : 'weigh-in'}
      saved={saved}
      read={{ value: saved?.value.value ?? null }}
      missing={(f) => f.value == null}
      update={{ command: 'update_measurement', input: ({ value }) => (value != null ? { value } : {}) }}
      create={{ command: 'log_weight', input: (f) => ({ massKg: f.value!, method: 'manual' }) }}
      remove="delete_measurement"
      noteHint={kind === 'weight' ? 'After a salty dinner, new scale…' : undefined}
    >
      {(form, set) => (
        <>
          <CellField label={`${name} (${UNITS[unit].symbol})`}>
            <NumberCell si={form.value ?? undefined} unit={unit} locked={false} label={name} group="weigh" order={0} onCommit={(si) => set('value', si != null && si > 0 ? si : null)} />
          </CellField>
          <Label>{last ? `Last: ${measurementText(units, kind, last.value, hide)}, ${dayInWords(dayOfAt(last.at))} at ${clock(clockOf(last.at))}` : saved ? ' ' : 'Your first weigh-in.'}</Label>
        </>
      )}
    </ReadingEditor>
  );
}
