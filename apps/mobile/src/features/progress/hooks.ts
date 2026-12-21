import { draftsTable } from '../../data/engine';
import { useLocal } from '../../data/hooks';
import { useUserScope } from '../../user/UserScope';
import { LIFTS_DRAFT, chosenLifts } from './lifts';

/** The lifts the Together section follows; live, so picking one redraws the tab. */
export function useChosenLifts(): string[] {
  const { engine } = useUserScope();
  return useLocal(engine, [draftsTable(LIFTS_DRAFT.kind)], () => chosenLifts(engine));
}
