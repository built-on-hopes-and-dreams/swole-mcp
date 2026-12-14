import { createContext, use, type ReactNode } from 'react';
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
  /** Editing actions (live and plan). Null when read-only. */
  actions: PlanActions | null;
  /** Live only: the running workout, and ticking a set. */
  live?: { workoutId: string; complete: (instanceId: string, setId: string) => void; reset: (instanceId: string, setId: string) => void };
  /** Opens the exercise picker to replace this exercise. */
  replace?: (instanceId: string) => void;
  /** View only: a short mark beside a set (a record, later). */
  mark?: (setId: string) => string | undefined;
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
