import { useState } from 'react';
import { View } from 'react-native';
import { inSentence, setLabels, setName, setType, type CountedSets, type SetTypeId, type ResolvedUnits, type WorkoutExercise, type WorkoutSet } from '@swole/shared';
import { useStore, type StoreApi } from 'zustand';
import { NO_LIVE_RECORDS, type LiveRecordsState } from '../performance/live';
import { SetPerformance } from '../performance/SetPerformance';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { useDialog } from '../../ui/dialog/DialogHost';
import { NoteField } from '../../ui/NoteField';
import { Label } from '../../ui/Text';
import type { PlanActions } from './planEdits';
import { REST_MAX_SEC, REST_PRESETS, formatRest, formatRestClock } from './format';
import { DurationCell } from '../../ui/duration/DurationCell';
import { SelectField } from '../../ui/SelectField';
import { SetMark, setTypeMark } from '../../ui/SetMark';
import { SheetTitle } from '../../ui/SheetTitle';
import { ChipWrap } from '../../ui/ChipWrap';
import { Tabs } from '../../ui/Tabs';
import { useKeyboardsGone } from '../../ui/keyboard/useKeyboardsGone';

const TABS = [
  { key: 'performance', label: 'Performance' },
  { key: 'settings', label: 'Set settings' },
] as const;

/**
 * Options for one set: type (only the ones this exercise offers), rest after it, a note, delete. A done
 * set has two tabs, how it performed (open first) and these settings; one still to do has only the settings.
 * Rendered by DialogHost at the app root, so the store's actions come in as a prop.
 */
export function SetOptionsSheet({
  exercise: e,
  set: s,
  actions: a,
  performance,
  counted,
  close,
  restDefault,
}: {
  exercise: WorkoutExercise;
  set: WorkoutSet;
  actions: PlanActions;
  /** A completed set's ranks (ADR 0024), and the units to show them in. */
  performance?: { records: StoreApi<LiveRecordsState>; units: ResolvedUnits };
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

  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker={e.name} glyph="dumbbell" title={setName(type, label)} lead={<SetMark mark={label} color={t.colors.setType[type]} />} />

      {performance ? (
        <Tabs
          tabs={TABS}
          value={tab}
          onChange={(next) => {
            void keyboardsGone();
            setTab(next);
          }}
        />
      ) : null}
      {performance && tab === 'performance' ? (
        <SetPerformance ranks={ranks} exercise={e} units={performance.units} none={counted.has(type) ? undefined : 'Sets of this type don’t count toward your records.'} />
      ) : null}

      {/* Kept while the other tab shows, so a note being written stays as it is. */}
      <View style={{ gap: t.space.md, display: tab === 'settings' ? 'flex' : 'none' }}>
        <SelectField<SetTypeId>
          label="Type"
          value={type}
          options={typeOptions}
          hint={counted.has(type) ? setType(type).detail : `${setType(type).detail}. Not in your totals.`}
          onChange={(id) => {
            setTypeState(id);
            a.setSetType(e.id, s.id, id);
          }}
        />

        <View style={{ gap: t.space.sm }}>
          <Label>Rest after</Label>
          <RestPicker
            value={rest}
            fallback={restDefault}
            onChange={(next) => {
              setRest(next);
              a.setRest(e.id, s.id, next);
            }}
          />
        </View>

        <NoteField label="Note" value={s.note} onType={(n) => a.typeSetNote(e.id, s.id, n)} onCommit={(n) => a.setSetNote(e.id, s.id, n)} placeholder="Felt easy, pin 6, spotter…" />
      </View>

      <View style={{ flexDirection: 'row', gap: t.space.sm, marginTop: t.space.sm }}>
        {tab === 'settings' ? <GhostButton label="Delete set" glyph="trash" tone="danger" onPress={remove} style={{ flex: 1 }} /> : null}
        <GhostButton label="Done" tone="accent" solid onPress={() => close()} style={{ flex: 1 }} />
      </View>
    </View>
  );
}


/**
 * Rest after a set, picked like any duration (ADR 0045): a field that opens the wheels on itself,
 * with the presets under it, edge to edge with the field: one row, or two where the text is too large for one.
 */
function RestPicker({ value, fallback, onChange }: { value: number | null; fallback: number; onChange: (sec: number | null) => void }) {
  const t = useTheme();
  const off = value == null || value === 0;
  return (
    <View style={{ gap: t.space.xs }}>
      <View style={{ flexDirection: 'row' }}>
        <DurationCell
          sec={off ? undefined : value}
          locked={false}
          placeholder={formatRest(null)}
          title="Rest after"
          start={fallback}
          maxSec={REST_MAX_SEC}
          clearLabel="Off"
          format={formatRestClock}
          onCommit={(sec) => onChange(sec && sec > 0 ? sec : null)}
        />
      </View>
      <ChipWrap>
        {REST_PRESETS.map((sec) => (
          <Chip key={sec} fill label={formatRest(sec)} active={sec === value} accessibilityState={{ selected: sec === value }} onPress={() => onChange(sec)} />
        ))}
      </ChipWrap>
    </View>
  );
}
