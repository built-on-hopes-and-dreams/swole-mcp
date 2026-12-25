import { router } from 'expo-router';
import { bestMedal, recordAchievements, type Workout } from '@swole/shared';
import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { useStatBasis } from '../exercises/catalog';
import { useProfile } from '../profile/data';
import { NavList, NavRow } from '../../ui/NavRow';
import { AgentRow } from '../live/AgentRow';
import { headlineOf, lengthOf, workoutStats } from './format';

/** Finished workouts as rows: date and length, then the name and its headline number, and its records' medal. Opens the detail. */
export function WorkoutList({ workouts }: { workouts: readonly Workout[] }) {
  const { profile, units } = useProfile();
  const basis = useStatBasis();
  return (
    <NavList>
      {workouts.map((w) => {
        const head = headlineOf(workoutStats(w, { ...basis, bodyMassKg: w.bodyMassKg ?? profile.bodyMassKg }, units));
        // Its PRs (ADR 0024): the best medal, and how many sets or session totals hold one.
        const medal = bestMedal(w.records);
        const n = medal ? recordAchievements(w.records).length : 0;
        return (
          <AgentRow key={w.id} root="workouts" id={w.id}>
            <NavRow
              detail={`${workoutDate(w.startedAt)} · ${lengthOf(w)}`}
              title={`${w.name} · ${head.id === 'sets' ? `${head.text} sets` : head.text}`}
              onPress={() => router.push({ pathname: '/workout/history/[id]', params: { id: w.id } })}
              accessory={medal ? <Medal rank={medal} size={16} count={n} /> : undefined}
              accessoryLabel={medal ? `${n} ${n === 1 ? 'PR' : 'PRs'}, best ${MEDAL_NAMES[medal].toLowerCase()}` : undefined}
            />
          </AgentRow>
        );
      })}
    </NavList>
  );
}

export const workoutDate = (iso: string) => new Date(iso).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' });
