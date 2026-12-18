import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { setType, type PerfRank, type SetTypeId, type ResolvedUnits, type WorkoutExercise, type WorkoutSet } from '@swole/shared';
import { SetPerformance } from '../performance/SetPerformance';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { CELL_H } from '../../ui/cellSize';
import { useDialog } from '../../ui/dialog/DialogHost';
import { NoteField } from '../../ui/NoteField';
import { Body, Label } from '../../ui/Text';
import type { PlanActions } from './planEdits';
import { REST_MAX_SEC, REST_PRESETS, formatRest } from './format';
import { useDurationPopover } from '../../ui/duration/DurationPopover';
import { SelectField } from '../../ui/SelectField';
import { SetMark, setTypeMark } from '../../ui/SetMark';
import { SheetTitle } from '../../ui/SheetTitle';

/**
 * Options for one set: how it performed (once done), type (only the ones this exercise offers),
 * rest after it, a note, delete.
 * Rendered by DialogHost at the app root, so the store's actions come in as a prop.
 */
export function SetOptionsSheet({
  exercise: e,
  set: s,
  label,
  actions: a,
  performance,
  close,
  restDefault,
}: {
  exercise: WorkoutExercise;
  set: WorkoutSet;
  label: string;
  actions: PlanActions;
  /** A completed set's ranks (ADR 0024), and the units to show them in. */
  performance?: { ranks: readonly PerfRank[]; units: ResolvedUnits };
  close: (after?: () => void) => void;
  /** Rest that "Add rest" sets: the exercise's saved default, else the app's. */
  restDefault: number;
}) {
  const t = useTheme();
  const dialog = useDialog();
  const [type, setTypeState] = useState(s.type);
  const [rest, setRest] = useState(s.restSec);
  // A dropdown, each type with its colour mark (ADR 0039).
  const typeOptions = e.setTypes.map((id) => ({
    value: id,
    label: setType(id).label,
    mark: { text: setTypeMark(id), color: t.colors.setType[id] },
  }));

  const remove = () =>
    close(async () => {
      if (await dialog.confirm({ title: `Delete set ${label}?`, confirmLabel: 'Delete', tone: 'danger' })) a.removeSet(e.id, s.id);
    });

  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker={e.name} glyph="dumbbell" title={`Set ${label}`} lead={<SetMark mark={setTypeMark(type)} color={t.colors.setType[type]} />} />

      {performance ? (
        <View style={{ gap: t.space.sm }}>
          <Label>Performance</Label>
          <SetPerformance ranks={performance.ranks} exercise={e} units={performance.units} />
        </View>
      ) : null}

      <SelectField<SetTypeId>
        label="Type"
        value={type}
        options={typeOptions}
        hint={setType(type).detail}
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

      <View style={{ gap: t.space.sm }}>
        <Label>Note</Label>
        <NoteField value={s.note} onType={(n) => a.typeSetNote(e.id, s.id, n)} onCommit={(n) => a.setSetNote(e.id, s.id, n)} placeholder="Felt easy, pin 6, spotter…" />
      </View>

      <View style={{ flexDirection: 'row', gap: t.space.sm, marginTop: t.space.sm }}>
        <GhostButton label="Delete set" glyph="trash" tone="danger" onPress={remove} style={{ flex: 1 }} />
        <GhostButton label="Done" tone="accent" solid onPress={() => close()} style={{ flex: 1 }} />
      </View>
    </View>
  );
}


/**
 * Rest after a set, picked like any duration (ADR 0045): a field that opens the wheels on itself,
 * with the presets in one row of equal cells under it, edge to edge with the field.
 */
function RestPicker({ value, fallback, onChange }: { value: number | null; fallback: number; onChange: (sec: number | null) => void }) {
  const t = useTheme();
  const picker = useDurationPopover();
  const off = value == null || value === 0;
  return (
    <View style={{ gap: t.space.xs }}>
      <Pressable
        ref={picker.ref}
        accessibilityRole="button"
        accessibilityLabel={`Rest after, ${formatRest(value)}`}
        onPress={() =>
          picker.open({
            value: off ? undefined : value,
            fallback,
            maxSec: REST_MAX_SEC,
            onCommit: (sec) => onChange(sec > 0 ? sec : null),
            onClear: off ? undefined : () => onChange(null),
            clearLabel: 'Off',
          })
        }
        style={({ pressed }) => ({
          height: CELL_H,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: t.radius.sm,
          backgroundColor: pressed ? t.colors.line : t.colors.raised,
        })}
      >
        <Body weight="700" style={{ fontSize: 18, fontVariant: ['tabular-nums'], color: off ? t.colors.inkMuted : t.colors.ink }}>
          {formatRest(value)}
        </Body>
      </Pressable>
      <View style={{ flexDirection: 'row', gap: t.space.xs }}>
        {REST_PRESETS.map((sec) => (
          <View key={sec} style={{ flex: 1 }}>
            <Chip label={formatRest(sec)} active={sec === value} accessibilityState={{ selected: sec === value }} onPress={() => onChange(sec)} />
          </View>
        ))}
      </View>
    </View>
  );
}
