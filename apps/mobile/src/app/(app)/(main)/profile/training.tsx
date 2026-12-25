import { router } from 'expo-router';
import { View } from 'react-native';
import { SET_TYPES, type SetTypeId } from '@swole/shared';
import { quiet } from '../../../../features/diet/actions';
import { useStatBasis } from '../../../../features/exercises/catalog';
import { useTheme } from '../../../../theme/ThemeProvider';
import { NavList } from '../../../../ui/NavRow';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { useUserScope } from '../../../../user/UserScope';
import { Section } from '../../../../ui/Section';
import { TileGrid } from '../../../../ui/TileGrid';

/**
 * Profile > Training: which kinds of set count (ADR 0068), and the timers that speak (ADR 0071). A choice is
 * one command and shows at once; every total, chart and muscle picture is worked out again from it.
 */
export default function TrainingSettings() {
  const t = useTheme();
  const { engine } = useUserScope();
  const { counted } = useStatBasis();
  const choose = (id: SetTypeId) => void quiet(engine, 'update_profile', { setCounts: { [id]: !counted.has(id) } });
  return (
    <Screen>
      <PageHeader eyebrow="Profile" title="Training" about="What counts in your numbers, and your timers." />
      <View style={{ gap: t.space.xl }}>
        <Section
          title="Sets that count"
          about="Volume, sets, reps, records, charts and muscles follow this, past workouts too. Medals you already earned stay as they are. A left and a right set together are one set; each works its own side of the body."
        >
          <NavList>
            {SET_TYPES.map((s) => (
              <ToggleRow key={s.id} label={s.label} about={s.detail} checked={counted.has(s.id)} locked={s.choice ? undefined : 'Always counts toward your numbers.'} onToggle={() => choose(s.id)} />
            ))}
          </NavList>
        </Section>
        <TileGrid tiles={[{ key: 'timers', glyph: 'voice', title: 'Timers', onPress: () => router.push('/workout/timers') }]} />
      </View>
    </Screen>
  );
}
