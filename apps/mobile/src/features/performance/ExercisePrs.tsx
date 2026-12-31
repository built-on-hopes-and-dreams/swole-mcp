import { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { useStore } from 'zustand';
import type { Medal as Rank, MedalRecord, ResolvedUnits, WorkoutExercise, WorkoutRecord } from '@swole/shared';
import { GhostButton } from '../../ui/Button';
import { useDialog } from '../../ui/dialog/DialogHost';
import { Medal } from '../../ui/Medal';
import { SheetTitle } from '../../ui/SheetTitle';
import { useTheme } from '../../theme/ThemeProvider';
import { usePlanEditor } from '../workout/PlanContext';
import { NO_LIVE_RECORDS } from './live';
import { exercisePrs, prsSay } from './present';
import { RecordList, type RecordsOf } from './RecordList';

const NONE: readonly WorkoutRecord[] = [];

/**
 * An exercise's PRs beside its name, on every card of a workout, open or closed (ADR 0024): the best medal and, with more than one, how
 * many. In the running workout they follow the ticks; in a finished one they are the ones stored. A tap lists them.
 */
export function ExercisePrs({ exercise: e, units }: { exercise: WorkoutExercise; units: ResolvedUnits }) {
  const ed = usePlanEditor();
  const live = ed.live?.records ?? NO_LIVE_RECORDS;
  const mine = useMemo(() => new Set([e.id]), [e.id]);
  const now = () => exercisePrs((ed.live ? live.getState().ranks?.records : ed.records) ?? NONE, mine);
  // As text, so a tick on another exercise draws nothing here.
  const running = useStore(live, (s) => {
    const p = exercisePrs(s.ranks?.records ?? NONE, mine);
    return p.best ? `${p.best} ${p.count}` : '';
  });
  const stored = useMemo(() => exercisePrs(ed.records ?? NONE, mine), [ed.records, mine]);
  const [best, count] = ed.live ? running.split(' ').map(Number) : [stored.best ?? 0, stored.count];
  return best && count ? <PrsMark exercise={e} best={best as Rank} count={count} records={() => now().records} units={units} /> : null;
}

/** The medal that stands for an exercise's PRs, with how many there are from two on; a tap lists them. */
export function PrsMark({ exercise: e, best, count, records, units }: { exercise: RecordsOf['exercises'][number]; best: Rank; count: number; /** Read when it is tapped. */ records: () => readonly MedalRecord[]; units: ResolvedUnits }) {
  const t = useTheme();
  const dialog = useDialog();
  const open = () => {
    const held = records();
    dialog.sheet((close) => (
      <View style={{ gap: t.space.md }}>
        <SheetTitle kicker="PRs" glyph="trophy" title={e.name} />
        <RecordList workout={{ exercises: [e], records: held }} units={units} alone />
        <GhostButton label="Done" tone="accent" solid onPress={() => close()} style={{ marginTop: t.space.sm }} />
      </View>
    ));
  };
  return (
    <Pressable
      onPress={open}
      hitSlop={{ top: 12, bottom: 12, left: 8, right: 4 }}
      accessibilityRole="button"
      accessibilityLabel={`${e.name}: ${prsSay(count, best)}`}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      <Medal rank={best} size={20} count={count > 1 ? count : undefined} heard={false} />
    </Pressable>
  );
}
