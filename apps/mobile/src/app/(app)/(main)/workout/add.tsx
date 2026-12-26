import { setCount } from '@swole/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { ExerciseList } from '../../../../features/exercises/ExerciseList';
import { useExercise, useExercises, useStatBasis } from '../../../../features/exercises/catalog';
import { sessionContext } from '../../../../features/exercises/search';
import { planTargetOf, usePlanTarget, type PlanTarget } from '../../../../features/workout/planTarget';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { GhostButton } from '../../../../ui/Button';
import { SheetTitle } from '../../../../ui/SheetTitle';

/**
 * Add or replace an exercise: search the whole library in a bottom drawer. Changes the running
 * workout, or the template in the editor (`target=template`).
 */
export default function AddExercise() {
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
        <SheetTitle
          kicker={replace ? 'Replace' : superset ? 'Add to superset' : target === 'template' ? 'Add to template' : 'Add to workout'}
          glyph="dumbbell"
          title={replace && replacing ? replacing.name : 'Exercises'}
          aside={<NewButton replace={replace} superset={superset} target={target} />}
        />
      }
    >
      <Picker replace={replace} superset={superset} replacing={replacing} target={target} />
    </Drawer>
  );
}

interface Place {
  replace?: string;
  superset?: string;
  target: PlanTarget;
}

/** Closes the drawer onto the form of a new exercise, which then takes the place this drawer was opened for. */
function useCreate({ replace, superset, target }: Place) {
  const drawer = useDrawer();
  return (name: string) =>
    drawer.close(() => router.push({ pathname: '/exercise/edit', params: { name, target, ...(replace ? { replace } : { add: '1', ...(superset ? { superset } : {}) }) } }));
}

function NewButton(place: Place) {
  const create = useCreate(place);
  return <GhostButton label="New" glyph="plus" tone="accent" accessibilityLabel="New exercise" onPress={() => create('')} />;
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
  const create = useCreate({ replace, superset, target });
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
      onCreate={create}
    />
  );
}
