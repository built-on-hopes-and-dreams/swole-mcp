import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { ExerciseList } from '../../../../features/exercises/ExerciseList';
import { useExercise } from '../../../../features/exercises/catalog';
import { useActiveWorkout, useWorkoutActions } from '../../../../features/workout/hooks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { Display, Label } from '../../../../ui/Text';

/** Add or replace an exercise in the active workout: search the whole library in a bottom drawer. */
export default function AddExercise() {
  const t = useTheme();
  const { replace } = useLocalSearchParams<{ replace?: string }>();
  const replacingId = useActiveWorkout((s) => s.workout?.exercises.find((e) => e.id === replace)?.exerciseId ?? '');
  const replacing = useExercise(replacingId);
  return (
    <Drawer
      heightRatio={0.92}
      header={
        <View style={{ gap: t.space.xs }}>
          <Label>{replace ? 'Replace' : 'Add'}</Label>
          <Display size={24} numberOfLines={1}>
            {replace && replacing ? replacing.name : 'Exercise'}
          </Display>
        </View>
      }
    >
      <Picker replace={replace} replacing={replacing} />
    </Drawer>
  );
}

function Picker({ replace, replacing }: { replace?: string; replacing?: Parameters<typeof ExerciseList>[0]['replacing'] }) {
  const actions = useWorkoutActions();
  const drawer = useDrawer();
  return (
    <ExerciseList
      replacing={replacing}
      onSelect={(ex) => {
        // Change the workout now; the card is there as the drawer slides away.
        if (replace) actions.replaceExercise(replace, ex);
        else actions.addExercise(ex);
        drawer.close();
      }}
      onInfo={(ex) => router.push({ pathname: '/exercise/[id]', params: { id: ex.id } })}
      onCreate={(name) =>
        drawer.close(() =>
          router.push({ pathname: '/exercise/edit', params: { name, ...(replace ? { replace } : { add: '1' }) } }),
        )
      }
    />
  );
}
