import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { ResolvedUnits, WorkoutExercise } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { CountBadge } from '../../ui/CountBadge';
import { useScrollHold } from '../../ui/useScrollHold';
import { Body } from '../../ui/Text';
import { PerfProfiler } from '../../lib/PerfProfiler';
import { ExerciseCard, ExerciseCardSkeleton } from './ExerciseCard';

/**
 * The list of exercise cards of a plan (ADR 0023): the active workout, the template editor, a
 * template's summary and a finished workout all show the same cards. What they can do comes from
 * the PlanEditor around them (PlanContext); this file holds the list, its open cards and the row
 * shown while one is dragged.
 */

/** Which cards are open. Opening one never moves another; closing one holds the scroll still. */
export function usePlanCards(initialOpen: () => string[]) {
  const hold = useScrollHold();
  const { reserve } = hold;
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => new Set(initialOpen()));
  const toggle = useCallback(
    (id: string, collapsingBy: number) => {
      reserve(collapsingBy);
      setOpenIds((cur) => {
        const next = new Set(cur);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [reserve],
  );
  return { openIds, setOpenIds, toggle, hold };
}

/** The compact row a card turns into while it is dragged to a new place. */
export function useReorderRow(exercises: readonly WorkoutExercise[], live: boolean) {
  const t = useTheme();
  return useCallback(
    (id: string) => {
      const e = exercises.find((x) => x.id === id);
      if (!e) return null;
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
          <Body weight="700" style={{ flex: 1, fontSize: 18 }} numberOfLines={1}>
            {e.name}
          </Body>
          {live ? (
            <CountBadge done={e.sets.filter((s) => s.doneAt).length} total={e.sets.length} open={false} />
          ) : (
            <CountBadge label={setsLabel(e.sets.length)} open={false} />
          )}
        </View>
      );
    },
    [exercises, live, t.space.md],
  );
}

export const setsLabel = (n: number) => `${n} ${n === 1 ? 'set' : 'sets'}`;

/** Cards that turn from skeleton to real card in each frame once the screen is ready. */
const BATCH = 3;

/**
 * How many cards render for real: none until `ready`, then BATCH at once and BATCH more each frame.
 * Each frame then stays short, so the screen answers touches while a long plan fills in, instead of
 * freezing for one long render of every card. Once all have rendered, new cards render at once.
 */
function useCardsShown(total: number, ready: boolean): number {
  const [n, setN] = useState(0);
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (!ready || all) return;
    if (n >= total) {
      setAll(true);
      return;
    }
    const id = requestAnimationFrame(() => setN((x) => x + BATCH));
    return () => cancelAnimationFrame(id);
  }, [ready, all, n, total]);
  // The first batch renders in the same render that turns `ready` on: no frame of only skeletons.
  return all ? total : ready ? Math.min(Math.max(n, BATCH), total) : 0;
}

/** The cards, edge to edge under a hairline. Skeletons until `ready` (ADR 0003), then filled in a few per frame. */
export function PlanCards({
  exercises,
  units,
  openIds,
  onToggle,
  ready = true,
  onSetDone,
  reveal,
  empty,
}: {
  exercises: readonly WorkoutExercise[];
  units: ResolvedUnits;
  openIds: ReadonlySet<string>;
  onToggle: (id: string, collapsingBy: number) => void;
  ready?: boolean;
  onSetDone?: (id: string, bodyHeight: () => number) => void;
  /** The card that auto-advance just opened, and a counter that changes each time. */
  reveal?: { id: string; n: number };
  empty: ReactNode;
}) {
  const t = useTheme();
  const shown = useCardsShown(exercises.length, ready);
  return (
    <PerfProfiler id="cards">
    <View style={{ borderTopWidth: 1, borderColor: t.colors.line }}>
      {!ready ? (
        exercises.map((e) => <ExerciseCardSkeleton key={e.id} exercise={e} open={openIds.has(e.id)} />)
      ) : exercises.length === 0 ? (
        <Body tone="muted" style={{ padding: t.space.md }}>
          {empty}
        </Body>
      ) : (
        exercises.map((e, i) =>
          i >= shown ? (
            <ExerciseCardSkeleton key={e.id} exercise={e} open={openIds.has(e.id)} />
          ) : (
          <ExerciseCard
            key={e.id}
            exercise={e}
            index={i}
            open={openIds.has(e.id)}
            onToggle={onToggle}
            onSetDone={onSetDone}
            revealKey={reveal?.id === e.id ? reveal.n : 0}
            units={units}
          />
          ),
        )
      )}
    </View>
    </PerfProfiler>
  );
}
