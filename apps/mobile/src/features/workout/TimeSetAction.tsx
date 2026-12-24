import type { CommandInput, CommandOutput, Timer, WorkoutExercise } from '@swole/shared';
import { useUserScope } from '../../user/UserScope';
import { useDialog } from '../../ui/dialog/DialogHost';
import { IconAction } from '../../ui/IconAction';
import { guarded } from '../diet/actions';
import { useExercisePref } from '../exercises/catalog';
import { usePlanEditor } from './PlanContext';
import { finishTimedSet } from './setTiming';
import { useTimedSet, workoutTimer } from './timer';
import { LiveTimerSheet, SetTimerSheet } from './TimerSheets';
import { startersFor, useTimers } from './timers';

/**
 * Times the next open set of an exercise that records time (ADR 0071), in a live workout: with the
 * exercise's timer, or after asking once which. While it runs, it opens the clock. `setIds`: the sets it
 * is for (a superset's run of them), in order. Nothing to time, nothing shown.
 */
export function TimeSetAction({ exercise: e, setIds, bodyHeight, size }: { exercise: WorkoutExercise; setIds?: readonly string[]; /** The open card's height, for the scroll hold when the timed set finishes it. */ bodyHeight: () => number; size?: number }) {
  const ed = usePlanEditor();
  const live = ed.mode === 'live' ? ed.live : undefined;
  const { engine, activeWorkout } = useUserScope();
  const dialog = useDialog();
  const timers = useTimers();
  const pref = useExercisePref(e.exerciseId);
  const timing = useTimedSet(live?.workoutId, e.id);
  const mine = setIds ? e.sets.filter((s) => setIds.includes(s.id)) : e.sets;
  const next = mine.find((s) => !s.doneAt);
  const running = timing !== null && mine.some((s) => s.id === timing);
  if (!live || !e.metrics.includes('duration') || (!next && !running)) return null;

  const watch = () => dialog.sheet((close) => <LiveTimerSheet workoutId={live.workoutId} active={activeWorkout} onClose={() => close()} />);
  const start = (choice: 'stopwatch' | Timer) => {
    const set = { exerciseId: e.id, setId: next!.id };
    // One clock: a set of another exercise still being timed is written down first.
    finishTimedSet(activeWorkout);
    live.timing(e.id, bodyHeight);
    if (choice === 'stopwatch') workoutTimer.stopwatch(live.workoutId, set);
    else workoutTimer.start(choice, { workoutId: live.workoutId, set, targetSec: next!.values.duration, thenRestSec: next!.restSec });
    watch();
  };
  const ask = () =>
    dialog.sheet((close) => (
      <SetTimerSheet
        name={e.name}
        timers={timers}
        starters={startersFor(timers)}
        close={close}
        onPick={async (choice) => {
          if (choice === 'stopwatch') return start(choice);
          // A ready-made one becomes theirs, and the exercise keeps it: one change.
          const groupId = engine.uuid();
          const made = 'id' in choice ? choice : await guarded(async () => {
            const r = await engine.run<CommandOutput<'create_timer'>>('create_timer', choice satisfies CommandInput<'create_timer'>, { groupId });
            return engine.aggregate('timer', { id: r.output.timer.id })!.value;
          });
          if (!made) return;
          void guarded(() => engine.run('set_exercise_preference', { exerciseId: e.exerciseId, timerId: made.id }, { groupId }));
          start(made);
        }}
      />
    ));
  const own = timers.find((x) => x.id === pref?.timerId);
  return <IconAction glyph="stopwatch" size={size} active={running} label={running ? 'Open the running timer' : 'Time the next set'} onPress={() => (running ? watch() : own ? start(own) : ask())} />;
}
