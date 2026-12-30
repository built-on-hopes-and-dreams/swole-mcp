import { useCallback, useMemo, useState } from 'react';
import Storage from 'expo-sqlite/kv-store';
import { useFocusEffect } from 'expo-router';
import { useUserScope } from '../../user/UserScope';
import { useFirstWorkoutStart } from '../calendar/hooks';
import { useStatBasis } from '../exercises/catalog';
import { useProfile } from '../profile/data';
import { useFinishedLocal } from './history';
import { statContextOf } from './format';
import { finishedWorkouts } from './read';
import { WINDOWS, comparedSince, trainingWindow, type TrainingWindow, type WindowDays } from './window';

const KEY = 'dashboard-days';

/**
 * The dashboard's window and the days it covers. The choice stays on the phone. It slides to now every
 * time the screen is opened, and follows every finished workout as it changes, an agent's too.
 */
export function useTrainingWindow(): { days: WindowDays; setDays: (d: WindowDays) => void; window: TrainingWindow } {
  const { engine } = useUserScope();
  const { profile } = useProfile();
  const basis = useStatBasis();
  const [days, choose] = useState<WindowDays>(() => WINDOWS.find((d) => String(d) === Storage.getItemSync(KEY)) ?? WINDOWS[0]);
  const [now, setNow] = useState(() => Date.now());
  useFocusEffect(useCallback(() => setNow(Date.now()), []));
  const since = comparedSince(now, days);
  const workouts = useFinishedLocal(() => finishedWorkouts(engine, { started_at: { gte: new Date(since).toISOString() } }), [since]);
  const firstStart = useFirstWorkoutStart();
  const window = useMemo(
    () => trainingWindow(workouts, { now, days, firstStart, ctx: statContextOf(basis, profile.bodyMassKg) }),
    [workouts, now, days, firstStart, basis, profile.bodyMassKg],
  );
  return {
    days,
    setDays: (d) => {
      Storage.setItemSync(KEY, String(d));
      setNow(Date.now());
      choose(d);
    },
    window,
  };
}
