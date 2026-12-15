import { router } from 'expo-router';
import { useMemo } from 'react';
import { ExerciseList } from '../../../../features/exercises/ExerciseList';
import { useExercises, useExerciseStats } from '../../../../features/exercises/catalog';
import { useUserScope } from '../../../../user/UserScope';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';

/** Library > Exercises: every exercise with your sets, last session and trend; star to favourite, tap for details. */
export default function ExercisesPage() {
  const { library } = useUserScope();
  const all = useExercises();
  const stats = useExerciseStats();
  const sub = useMemo(() => {
    let trained = 0;
    let sets = 0;
    for (const s of stats.values()) {
      if (s.sessions > 0) trained++;
      sets += s.sets;
    }
    return trained ? `${trained} trained · ${sets} ${sets === 1 ? 'set' : 'sets'} in all · ${all.length} in the library` : `${all.length} in the library`;
  }, [stats, all.length]);
  return (
    <Screen scroll={false}>
      <PageHeader eyebrow="Library" title="Exercises" sub={sub} />
      <ExerciseList
        mode="browse"
        padded={false}
        showStar={{ toggle: (ex, on) => library.setFavorite(ex.id, on) }}
        onSelect={(ex) => router.push({ pathname: '/exercise/[id]', params: { id: ex.id } })}
        onCreate={(name) => router.push({ pathname: '/exercise/edit', params: { name } })}
      />
    </Screen>
  );
}
