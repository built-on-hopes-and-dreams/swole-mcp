import { useState } from 'react';
import { View } from 'react-native';
import { inSentence, perfMetricsFor, setLabels, setName, setType, type CountedSets, type SetTypeId, type ResolvedUnits, type WorkoutExercise, type WorkoutSet } from '@swole/shared';
import { useStore, type StoreApi } from 'zustand';
import { NO_LIVE_RECORDS, type LiveRecordsState } from '../performance/live';
import { SetPerformance } from '../performance/SetPerformance';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { useDialog } from '../../ui/dialog/DialogHost';
import { NoteField } from '../../ui/NoteField';
import { SetMedia } from '../media/AddMedia';
import type { PlanEditor } from './PlanContext';
import type { PlanActions } from './planEdits';
import { REST_MAX_SEC, formatRestClock } from './format';
import { DurationField } from '../../ui/DurationField';
import { FormGroup } from '../../ui/FormGroup';
import { Panes } from '../../ui/Panes';
import { SelectField } from '../../ui/SelectField';
import { SetMark, setTypeMark } from '../../ui/SetMark';
import { SheetTitle } from '../../ui/SheetTitle';
import { Tabs } from '../../ui/Tabs';
import { useKeyboardsGone } from '../../ui/keyboard/useKeyboardsGone';

const TABS = [
  { key: 'performance', label: 'Performance' },
  { key: 'settings', label: 'Set settings' },
] as const;

/**
 * Options for one set: type (only the ones this exercise offers), rest after it, a note, delete. A done
 * set has two tabs, how it performed (open first) and these settings; one still to do has only the settings. The sheet
 * keeps one height, whichever tab shows and however long the note.
 * Rendered by DialogHost at the app root, so the store's actions come in as a prop.
 */
export function SetOptionsSheet({
  exercise: e,
  set: s,
  actions: a,
  performance,
  counted,
  media,
  close,
  restDefault,
}: {
  exercise: WorkoutExercise;
  set: WorkoutSet;
  actions: PlanActions;
  /** A completed set's ranks (ADR 0024), and the units to show them in. */
  performance?: { records: StoreApi<LiveRecordsState>; units: ResolvedUnits };
  /** In a workout: where its photos and videos are kept. */
  media?: PlanEditor['media'];
  /** The set types the user counts (ADR 0068). */
  counted: CountedSets;
  close: (after?: () => void) => void;
  /** Where the rest wheels start when the set has none: the exercise's saved default, else the app's. */
  restDefault: number;
}) {
  const t = useTheme();
  const dialog = useDialog();
  const [type, setTypeState] = useState(s.type);
  const [rest, setRest] = useState(s.restSec);
  // Live: another type can rank it anew, or take it out of the records.
  const ranks = useStore(performance?.records ?? NO_LIVE_RECORDS, (r) => r.ranks?.sets.get(s.id)) ?? [];
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>(performance ? 'performance' : 'settings');
  const keyboardsGone = useKeyboardsGone();
  // Named after the type it has now, which this sheet changes.
  const label = setLabels(e.sets.map((x) => (x.id === s.id ? { type } : x)))[e.sets.findIndex((x) => x.id === s.id)]!;
  // A dropdown, each type with its colour mark (ADR 0039).
  const typeOptions = e.setTypes.map((id) => ({
    value: id,
    label: setType(id).label,
    mark: { text: setTypeMark(id), color: t.colors.setType[id] },
  }));

  const remove = () =>
    close(async () => {
      if (await dialog.confirm({ title: `Delete ${inSentence(setName(type, label))}?`, confirmLabel: 'Delete', tone: 'danger' })) a.removeSet(e.id, s.id);
    });

  const settings = (
    <View style={{ gap: t.space.md }}>
      <FormGroup>
        <SelectField<SetTypeId>
          label="Type"
          value={type}
          options={typeOptions}
          onChange={(id) => {
            setTypeState(id);
            a.setSetType(e.id, s.id, id);
          }}
        />
        <DurationField
          label="Rest after"
          value={rest || null}
          start={restDefault}
          maxSec={REST_MAX_SEC}
          none="Off"
          format={formatRestClock}
          onChange={(next) => {
            setRest(next);
            a.setRest(e.id, s.id, next);
          }}
        />
      </FormGroup>
      <NoteField label="Note" lines={2} value={s.note} onType={(n) => a.typeSetNote(e.id, s.id, n)} onCommit={(n) => a.setSetNote(e.id, s.id, n)} placeholder="Felt easy, pin 6, spotter…" />
      {media ? <SetMedia engine={media.engine} target={{ workoutId: media.workoutId, exerciseInstanceId: e.id, setId: s.id }} close={close} /> : null}
    </View>
  );

  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker={e.name} glyph="dumbbell" title={setName(type, label)} lead={<SetMark mark={label} color={t.colors.setType[type]} />} />

      {performance ? (
        <Tabs
          tabs={TABS}
          value={tab}
          onChange={(next) => {
            setTimeout(() => void keyboardsGone(), 2500); // probe only
            setTab(next);
          }}
        />
      ) : null}
      {performance ? (
        <Panes
          shown={tab}
          panes={[
            {
              key: 'performance',
              content: (
                <SetPerformance
                  ranks={ranks}
                  exercise={e}
                  units={performance.units}
                  none={counted.has(type) ? undefined : 'Sets of this type don’t count toward your records.'}
                  // Room for all it could ever rank, so another type changes no height either.
                  room={perfMetricsFor({ metrics: e.metrics, bodyFraction: 1 }).filter((m) => m.scope === 'set').length}
                />
              ),
            },
            { key: 'settings', content: settings },
          ]}
        />
      ) : (
        settings
      )}

      <View style={{ flexDirection: 'row', gap: t.space.sm, marginTop: t.space.sm }}>
        {tab === 'settings' ? <GhostButton label="Delete set" glyph="trash" tone="danger" onPress={remove} style={{ flex: 1 }} /> : null}
        <GhostButton label="Done" tone="accent" solid onPress={() => close()} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

