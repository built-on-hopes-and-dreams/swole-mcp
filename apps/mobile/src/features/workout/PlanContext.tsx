import { createContext, use, type ReactNode } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import type { Medal, PerfRank, WorkoutExercise, WorkoutRecord } from '@swole/shared';
import type { Engine } from '../../data/engine';
import type { PlanKind } from '../live/fields';
import type { LiveRecordsState } from '../performance/live';
import type { PlanActions } from './planEdits';

/**
 * What the exercise card and its set rows are showing (ADR 0023). One component serves:
 * - live: the active workout (tick sets, rest timers run),
 * - plan: a template being edited (same editing, nothing to tick),
 * - view: a finished workout or a template's summary (read-only).
 */
export type PlanMode = 'live' | 'plan' | 'view';

export interface PlanEditor {
  mode: PlanMode;
  /** Whose rows the cards show (their live marks name a workout's or a template's tables). */
  plan: PlanKind;
  /** Editing actions (live and plan). Null when read-only. */
  actions: PlanActions | null;
  /** Live only: the running workout, and ticking a set. */
  live?: {
    workoutId: string;
    complete: (instanceId: string, setId: string) => Promise<boolean>;
    reset: (instanceId: string, setId: string) => void;
    /** A set of this exercise is about to be timed: how tall its open card is, for when that finishes it. */
    timing: (instanceId: string, bodyHeight: () => number) => void;
    /** The workout's live ranks (ADR 0024): a medal on each set as it is ticked. */
    records: StoreApi<LiveRecordsState>;
  };
  /** Under each exercise's name, what its sets ask for: a plan is read without opening its cards. */
  brief?: boolean;
  /** Opens the exercise picker to replace this exercise. */
  replace?: (instanceId: string) => void;
  /** Opens it to add one to a superset with this exercise (ADR 0070). */
  addTo?: (instanceId: string) => void;
  /** The plan's exercises now, for a sheet that picks among them. */
  exercises?: () => readonly WorkoutExercise[];
  /** The user's own workout (running or finished): its photos and videos, shown on the cards and added there (ADR 0088). */
  media?: { engine: Engine; workoutId: string };
  /** View only: the finished workout's records, for each exercise's PRs (ADR 0024). */
  records?: readonly WorkoutRecord[];
  /** View only: the medal a set earned (ADR 0024). */
  medal?: (setId: string) => Medal | undefined;
  /** View only: how a completed set ranked, metric by metric (the set detail). */
  ranks?: (setId: string) => readonly PerfRank[] | undefined;
  /** View only, the user's own finished workout: share an exercise or a done set with friends (ADR 0029). */
  share?: { exercise: (instanceId: string) => void; set: (instanceId: string, setId: string) => void };
}

const Ctx = createContext<PlanEditor | null>(null);

export function PlanEditorProvider({ value, children }: { value: PlanEditor; children: ReactNode }) {
  return <Ctx value={value}>{children}</Ctx>;
}

export function usePlanEditor(): PlanEditor {
  const c = use(Ctx);
  if (!c) throw new Error('usePlanEditor must be inside PlanEditorProvider');
  return c;
}
