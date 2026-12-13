import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useProfile } from '../../../../../features/profile/data';
import { useActiveWorkout, useWorkoutActions } from '../../../../../features/workout/hooks';
import { setCountLine } from '../../../../../features/workout/format';
import { templateById } from '../../../../../features/workout/templates';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../../ui/Button';
import { PageHeader } from '../../../../../ui/PageHeader';
import { Screen } from '../../../../../ui/Screen';
import { StatStrip } from '../../../../../ui/StatStrip';
import { Body, Label } from '../../../../../ui/Text';

/** Template summary: what you're about to do, then Start. */
export default function TemplateSummary() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const tpl = templateById(id);
  const { units } = useProfile();
  const actions = useWorkoutActions();
  const running = useActiveWorkout((s) => s.workout !== null);

  if (!tpl) {
    return (
      <Screen>
        <PageHeader eyebrow="Template" title="Not found" sub="This template no longer exists." />
      </Screen>
    );
  }

  const sets = tpl.exercises.reduce((n, e) => n + e.sets.length, 0);
  const reps = tpl.exercises.reduce((n, e) => n + e.sets.reduce((r, s) => r + (s.values.reps ?? 0), 0), 0);

  const start = () => {
    actions.start(tpl);
    router.dismissTo('/');
    router.push('/workout/active');
  };

  return (
    <Screen
      footer={
        running ? (
          <PrimaryButton label="Resume current" onPress={() => router.push('/workout/active')} />
        ) : (
          <PrimaryButton label="Start" onPress={start} />
        )
      }
    >
      <PageHeader eyebrow="Template" title={tpl.name} sub={tpl.note || undefined} />
      <View>
        <StatStrip
          stats={[
            { label: 'Exercises', value: String(tpl.exercises.length) },
            { label: 'Sets', value: String(sets) },
            { label: 'Reps', value: reps ? String(reps) : '—' },
          ]}
        />
      </View>
      <View>
        {tpl.exercises.map((e, i) => (
          <View key={`${e.exerciseId}-${i}`} style={{ flexDirection: 'row', gap: t.space.md, paddingVertical: t.space.md, borderBottomWidth: 1, borderColor: t.colors.line }}>
            <Label style={{ width: 20, paddingTop: 4 }}>{String(i + 1).padStart(2, '0')}</Label>
            <View style={{ flex: 1, gap: 2 }}>
              <Body weight="700" style={{ fontSize: 18 }}>{e.name}</Body>
              <Body tone="muted">{setCountLine(e, units)}</Body>
            </View>
          </View>
        ))}
      </View>
      {running ? <Body tone="accent" style={{ marginTop: t.space.md }}>A workout is already running. Finish or cancel it first.</Body> : null}
    </Screen>
  );
}
