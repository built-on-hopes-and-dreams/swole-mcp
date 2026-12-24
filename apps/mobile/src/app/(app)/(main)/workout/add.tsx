import { setCount } from '@swole/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { ExerciseList } from '../../../../features/exercises/ExerciseList';
import { useExercise, useExercises, useStatBasis } from '../../../../features/exercises/catalog';
import { sessionContext } from '../../../../features/exercises/search';
import { planTargetOf, usePlanTarget, type PlanTarget } from '../../../../features/workout/planTarget';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { Display, Label } from '../../../../ui/Text';

/**
 * Add or replace an exercise: search the whole library in a bottom drawer. Changes the running
 * workout, or the template in the editor (`target=template`).
 */
export default function AddExercise() {
  const t = useTheme();
  const params = useLocalSearchParams<{ replace?: string; superset?: string; target?: string }>();
  const target = planTargetOf(params.target);
  const { replace, superset } = params;
  const { exercises } = usePlanTarget(target);
  const replacing = useExercise(exercises.find((e) => e.id === replace)?.exerciseId ?? '');
  return (
    <Drawer
      heightRatio={0.92}
      scroll={false}
      header={
        <View style={{ gap: t.space.xs }}>
          <Label>{replace ? 'Replace' : superset ? 'Add to superset' : target === 'template' ? 'Add to template' : 'Add'}</Label>
          <Display size={24} numberOfLines={1}>
            {replace && replacing ? replacing.name : 'Exercise'}
          </Display>
        </View>
      }
    >
      <Picker replace={replace} superset={superset} replacing={replacing} target={target} />
    </Drawer>
  );
}

function Picker({
  replace,
  superset,
  replacing,
  target,
}: {
  replace?: string;
  /** The exercise it joins, in a superset. */
  superset?: string;
  replacing?: Parameters<typeof ExerciseList>[0]['replacing'];
  target: PlanTarget;
}) {
  const { actions, exercises } = usePlanTarget(target);
  const all = useExercises();
  const { counted } = useStatBasis();
  const drawer = useDrawer();
  // What the workout or template already holds: muscles worked, gear in use, by the sets the user counts.
  const session = useMemo(() => {
    const byId = new Map(all.map((e) => [e.id, e]));
    return sessionContext(
      exercises.flatMap((we) => {
        const exercise = byId.get(we.exerciseId);
        return exercise ? [{ exercise, sets: setCount(we.sets.filter((s) => counted.has(s.type))) }] : [];
      }),
    );
  }, [all, exercises, counted]);
  return (
    <ExerciseList
      mode={replace ? 'replace' : 'add'}
      session={session}
      replacing={replacing}
      onSelect={(ex) => {
        // Change the plan now; the card is there as the drawer slides away.
        if (replace) actions.replaceExercise(replace, ex);
        else actions.addExercise(ex, superset);
        drawer.close();
      }}
      onInfo={(ex) => router.push({ pathname: '/exercise/[id]', params: { id: ex.id } })}
      onCreate={(name) =>
        drawer.close(() =>
          router.push({ pathname: '/exercise/edit', params: { name, target, ...(replace ? { replace } : { add: '1', ...(superset ? { superset } : {}) }) } }),
        )
      }
    />
  );
}
