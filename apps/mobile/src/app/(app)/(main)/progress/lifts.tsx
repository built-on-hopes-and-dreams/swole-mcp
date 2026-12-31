import { LIBRARY_TABLES } from '../../../../features/exercises/library';
import { useChosenLifts } from '../../../../features/progress/hooks';
import { liftCandidates, toggleLift } from '../../../../features/progress/lifts';
import { View } from 'react-native';
import { useFinishedLocal } from '../../../../features/workout/history';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Screen } from '../../../../ui/Screen';
import { CheckRow } from '../../../../ui/ToggleRow';
import { NavList } from '../../../../ui/NavRow';
import { Body, Label } from '../../../../ui/Text';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Progress > Lifts to follow (lifestyle B-5): the exercises with an estimated 1-rep max you have finished, each to
 * tick. Until you tick one, Progress follows the ones you train most; the choice stays on this phone.
 */
export default function LiftsPage() {
  const t = useTheme();
  const { engine, library } = useUserScope();
  const chosen = useChosenLifts();
  const candidates = useFinishedLocal(() => liftCandidates(engine, library), [library], LIBRARY_TABLES);
  return (
    <Screen title="Lifts to follow">
      {candidates.length ? (
        <View style={{ gap: t.space.md }}>
          {chosen.length ? null : <Label>Until you pick, the lifts you train most are shown</Label>}
          <NavList>
            {candidates.map((c) => (
              <CheckRow key={c.id} badge={c.glyph} label={c.name} checked={chosen.includes(c.id)} onToggle={() => toggleLift(engine, c.id, !chosen.includes(c.id))} />
            ))}
          </NavList>
        </View>
      ) : (
        <Body tone="muted">No weighted lifts yet</Body>
      )}
    </Screen>
  );
}
