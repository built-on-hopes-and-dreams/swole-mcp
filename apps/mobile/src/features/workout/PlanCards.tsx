import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { blockOf, blocksOf, type Block, type ResolvedUnits, type WorkoutExercise } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { CountBadge } from '../../ui/CountBadge';
import { useScrollHold } from '../../ui/useScrollHold';
import { Body } from '../../ui/Text';
import { PerfProfiler } from '../../lib/PerfProfiler';
import { ExerciseCard, ExerciseCardSkeleton } from './ExerciseCard';
import { SupersetCard, SupersetCardSkeleton } from './SupersetCard';
import { supersetName } from './SupersetSheets';
import { setsLabel } from './format';
import { type Reveal } from './PlanCard';

/**
 * The list of exercise cards of a plan (ADR 0023): the active workout, the template editor, a
 * template's summary and a finished workout all show the same cards. What they can do comes from
 * the PlanEditor around them (PlanContext); this file holds the list, its open cards and the row
 * shown while one is dragged.
 */

/**
 * Which cards are open, by their exercises: a superset is open while any of its exercises is, so making one or
 * splitting it leaves what was open open. Opening one never moves another; closing one holds the
 * scroll still.
 */
export function usePlanCards(initialOpen: () => string[]) {
  const hold = useScrollHold();
  const { reserve } = hold;
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => new Set(initialOpen()));
  const toggle = useCallback(
    (ids: readonly string[], collapsingBy: number) => {
      reserve(collapsingBy);
      setOpenIds((cur) => {
        const next = new Set(cur);
        if (ids.some((id) => next.has(id))) for (const id of ids) next.delete(id);
        else for (const id of ids) next.add(id);
        return next;
      });
    },
    [reserve],
  );
  return { openIds, setOpenIds, toggle, hold };
}

/** The cards' keys for the reorder list: a superset goes by its first exercise. */
export const cardKeys = (exercises: readonly WorkoutExercise[]) => blocksOf(exercises).map((b) => b.exercises[0]!.id);

/** The compact row a card turns into while it is dragged to a new place. */
export function useReorderRow(exercises: readonly WorkoutExercise[], live: boolean) {
  const t = useTheme();
  return useCallback(
    (id: string) => {
      const b = blockOf(exercises, id);
      if (!b) return null;
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
          {b.superset ? <Glyph name="link" size={18} color={t.colors.inkMuted} /> : null}
          <Body weight="700" style={{ flex: 1, fontSize: b.superset ? 15 : 18 }} numberOfLines={b.superset ? 2 : 1}>
            {b.superset ? supersetName(b) : b.exercises[0]!.name}
          </Body>
          {live ? (
            <CountBadge done={b.turns.filter((x) => x.set.doneAt).length} total={b.turns.length} open={false} />
          ) : (
            <CountBadge label={setsLabel(b.turns.map((x) => x.set))} open={false} />
          )}
        </View>
      );
    },
    [exercises, live, t],
  );
}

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
  onToggle: (ids: readonly string[], collapsingBy: number) => void;
  ready?: boolean;
  onSetDone?: (id: string, bodyHeight: () => number) => void;
  reveal?: Reveal;
  empty: ReactNode;
}) {
  const t = useTheme();
  const blocks = useMemo(() => blocksOf(exercises), [exercises]);
  const isOpen = (b: Block) => b.exercises.some((e) => openIds.has(e.id));
  const skeleton = (b: Block) =>
    b.superset ? <SupersetCardSkeleton key={b.key} block={b} open={isOpen(b)} /> : <ExerciseCardSkeleton key={b.key} exercise={b.exercises[0]!} open={isOpen(b)} />;
  const shown = useCardsShown(blocks.length, ready);
  // Once every card has its own height: one still a skeleton above it would move it after.
  const target = shown >= blocks.length ? reveal : undefined;
  return (
    <PerfProfiler id="cards">
    <View style={{ gap: t.space.sm }}>
      {!ready ? (
        blocks.map(skeleton)
      ) : blocks.length === 0 ? (
        <Body tone="muted" style={{ padding: t.space.md }}>
          {empty}
        </Body>
      ) : (
        blocks.map((b, i) => {
          if (i >= shown) return skeleton(b);
          const shared = { index: i, open: isOpen(b), onToggle, onSetDone, units, reveal: target && b.exercises.some((e) => target.ids.includes(e.id)) ? target : undefined };
          return b.superset ? <SupersetCard key={b.key} block={b} {...shared} /> : <ExerciseCard key={b.key} exercise={b.exercises[0]!} {...shared} />;
        })
      )}
    </View>
    </PerfProfiler>
  );
}
