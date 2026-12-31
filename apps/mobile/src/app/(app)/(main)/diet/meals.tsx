import { useSavedMeals } from '../../../../features/diet/hooks';
import { router } from 'expo-router';
import { View } from 'react-native';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { AgentRow } from '../../../../features/live/AgentRow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Screen } from '../../../../ui/Screen';
import { Body } from '../../../../ui/Text';

/** Saved meals (D-2): groups of foods logged together, each logged in one tap from Log food. Live: an agent's new meal glows in. */
export default function SavedMeals() {
  const t = useTheme();
  const meals = useSavedMeals();
  return (
    <Screen title="Saved meals" footer={<PrimaryButton label="New saved meal" onPress={() => router.push('/diet/meal')} />}>
      <View style={{ gap: t.space.md }}>
        <AgentAdding root="saved_meals" thing="a saved meal" />
        {meals.length ? (
          <NavList>
            {meals.map((m) => (
              <AgentRow key={m.id} root="saved_meals" id={m.id}>
                <NavRow badge="food" title={m.name} detail={`${m.items.length} ${m.items.length === 1 ? 'food' : 'foods'}`} onPress={() => router.push({ pathname: '/diet/meal', params: { id: m.id } })} />
              </AgentRow>
            ))}
          </NavList>
        ) : (
          <Body tone="muted">None yet. Save a meal from its menu on the food day, or make one here.</Body>
        )}
      </View>
    </Screen>
  );
}
