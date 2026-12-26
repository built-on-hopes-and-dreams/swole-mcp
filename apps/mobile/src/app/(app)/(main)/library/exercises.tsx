import { router } from 'expo-router';
import { useMemo } from 'react';
import { ExerciseList } from '../../../../features/exercises/ExerciseList';
import { useExercises, useExerciseStats } from '../../../../features/exercises/catalog';
import { useUserScope } from '../../../../user/UserScope';
import { IconButton } from '../../../../ui/IconButton';
import { PageNote } from '../../../../ui/PageNote';
import { Screen } from '../../../../ui/Screen';

const create = (name: string) => router.push({ pathname: '/exercise/edit', params: { name } });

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
    <Screen title="Exercises" scroll={false} action={<IconButton glyph="plus" accessibilityLabel="New exercise" onPress={() => create('')} />}>
      <PageNote>{sub}</PageNote>
      <ExerciseList
        mode="browse"
        padded={false}
        showStar={{ toggle: (ex, on) => library.setFavorite(ex.id, on) }}
        onSelect={(ex) => router.push({ pathname: '/exercise/[id]', params: { id: ex.id } })}
        onCreate={create}
      />
    </Screen>
  );
}
