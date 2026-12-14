import { router } from 'expo-router';
import type { Workout } from '@swole/shared';
import { useExerciseFacts } from '../exercises/catalog';
import { useProfile } from '../profile/data';
import { NavList, NavRow } from '../../ui/NavRow';
import { durationOf, headlineOf, workoutStats } from './format';

/** Finished workouts as rows: date and length, then the name and its headline number. Opens the detail. */
export function WorkoutList({ workouts }: { workouts: readonly Workout[] }) {
  const { profile, units } = useProfile();
  const facts = useExerciseFacts();
  return (
    <NavList>
      {workouts.map((w) => {
        const head = headlineOf(workoutStats(w, { facts, bodyMassKg: w.bodyMassKg ?? profile.bodyMassKg }, units));
        return (
          <NavRow
            key={w.id}
            label={`${workoutDate(w.startedAt)} · ${durationOf(w)}`}
            value={`${w.name} · ${head.id === 'sets' ? `${head.text} sets` : head.text}`}
            onPress={() => router.push({ pathname: '/workout/history/[id]', params: { id: w.id } })}
          />
        );
      })}
    </NavList>
  );
}

export const workoutDate = (iso: string) => new Date(iso).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' });
