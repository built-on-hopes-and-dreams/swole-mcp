import { draftsTable } from '../../data/engine';
import { useLocal } from '../../data/hooks';
import { useUserScope } from '../../user/UserScope';
import { useToday } from '../diet/days';
import { LIBRARY_TABLES } from '../exercises/library';
import { useProfile } from '../profile/data';
import { useFinishedLocal } from '../workout/history';
import { LIFTS_DRAFT, chosenLifts, liftsOf, mostTrained, type LiftView } from './lifts';

/** The lifts the user picked; live, so picking one redraws what follows them. */
export function useChosenLifts(): string[] {
  const { engine } = useUserScope();
  return useLocal(engine, [draftsTable(LIFTS_DRAFT.kind)], () => chosenLifts(engine));
}

/** The lifts followed (the picked ones, else the most trained) with their series, live, and their sessions. */
export function useLifts() {
  const { engine, library } = useUserScope();
  const { profile } = useProfile();
  const today = useToday();
  const chosen = useChosenLifts();
  const key = chosen.join(',');
  return useFinishedLocal(() => liftsOf(engine, library, chosen.length ? chosen : mostTrained(engine, library, today), profile.bodyMassKg), [key, library, today, profile.bodyMassKg], LIBRARY_TABLES);
}

/** One lift's series, live, or null when no finished workout has it. */
export function useLift(id: string | undefined): LiftView | null {
  const { engine, library } = useUserScope();
  const { profile } = useProfile();
  const { lifts } = useFinishedLocal(() => liftsOf(engine, library, id ? [id] : [], profile.bodyMassKg), [id, library, profile.bodyMassKg], LIBRARY_TABLES);
  return lifts[0] ?? null;
}
