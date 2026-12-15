import { useState } from 'react';
import { View } from 'react-native';
import { setType, type PerfRank, type ResolvedUnits, type WorkoutExercise, type WorkoutSet } from '@swole/shared';
import { SetPerformance } from '../performance/SetPerformance';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { useDialog } from '../../ui/dialog/DialogHost';
import { NoteField } from '../../ui/NoteField';
import { Body, Display, Label } from '../../ui/Text';
import type { PlanActions } from './planEdits';
import { REST_MAX_SEC, REST_PRESETS, formatRest } from './format';
import { DurationInput } from '../../ui/duration/DurationInput';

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

  const remove = () =>
    close(async () => {
      if (await dialog.confirm({ title: `Delete set ${label}?`, confirmLabel: 'Delete', tone: 'danger' })) a.removeSet(e.id, s.id);
    });

  return (
    <View style={{ gap: t.space.md }}>
      <View>
        <Display size={24}>Set {label}</Display>
        <Label numberOfLines={1}>{e.name}</Label>
      </View>

      {performance ? (
        <View style={{ gap: t.space.sm }}>
          <Label>Performance</Label>
          <SetPerformance ranks={performance.ranks} exercise={e} units={performance.units} />
        </View>
      ) : null}

      <Section title="Type">
        {e.setTypes.map((id) => (
          <Chip
            key={id}
            label={setType(id).label}
            active={id === type}
            accessibilityState={{ selected: id === type }}
            onPress={() => {
              setTypeState(id);
              a.setSetType(e.id, s.id, id);
            }}
          />
        ))}
      </Section>
      <Body tone="muted" style={{ marginTop: -t.space.sm }}>{setType(type).detail}</Body>

      <View style={{ gap: t.space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Label>Rest after · {formatRest(rest)}</Label>
          <Chip
            label={rest == null ? 'Add rest' : 'Off'}
            glyph={rest == null ? 'timer' : undefined}
            onPress={() => {
              const next = rest == null ? restDefault : null;
              setRest(next);
              a.setRest(e.id, s.id, next);
            }}
          />
        </View>
        {rest != null ? (
          <DurationInput
            value={rest}
            maxSec={REST_MAX_SEC}
            presets={REST_PRESETS}
            onChange={(sec) => {
              const next = sec > 0 ? sec : null;
              setRest(sec);
              a.setRest(e.id, s.id, next);
            }}
          />
        ) : null}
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

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }}>
      <Label>{title}</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>{children}</View>
    </View>
  );
}
