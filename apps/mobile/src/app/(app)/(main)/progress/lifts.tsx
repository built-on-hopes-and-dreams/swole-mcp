import { LIBRARY_TABLES } from '../../../../features/exercises/library';
import { useChosenLifts } from '../../../../features/progress/hooks';
import { liftCandidates, toggleLift } from '../../../../features/progress/lifts';
import { useFinishedLocal } from '../../../../features/workout/history';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Screen } from '../../../../ui/Screen';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { NavList } from '../../../../ui/NavRow';
import { Body } from '../../../../ui/Text';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Progress > Lifts to follow (lifestyle B-5, 2.9 Together): the exercises with an estimated 1-rep max
 * you have finished, each a switch. Nothing is picked for you; the choice stays on this phone.
 */
export default function LiftsPage() {
  const t = useTheme();
  const { engine, library } = useUserScope();
  const chosen = useChosenLifts();
  const candidates = useFinishedLocal(() => liftCandidates(engine, library), [library], LIBRARY_TABLES);
  return (
    <Screen title="Lifts to follow">
      {candidates.length ? (
        <NavList>
          {candidates.map((c) => (
            <ToggleRow key={c.id} label={c.name} checked={chosen.includes(c.id)} onToggle={() => toggleLift(engine, c.id, !chosen.includes(c.id))} />
          ))}
        </NavList>
      ) : (
        <Body tone="muted">No weighted lifts yet</Body>
      )}
    </Screen>
  );
}
