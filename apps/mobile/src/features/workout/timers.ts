import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { TIMER_STARTERS, aggregateTables, type Timer } from '@swole/shared';
import { WorkoutAlert } from '../../../modules/workout-alert';
import { useLocal } from '../../data/hooks';
import { useUserScope } from '../../user/UserScope';

export { timerLine } from './format';

const TIMER_TABLES = aggregateTables('timer');

/** The user's timers (ADR 0071), by name, kept live. */
export function useTimers(): readonly Timer[] {
  const { engine } = useUserScope();
  return useLocal(engine, TIMER_TABLES, () => engine.aggregates('timer', {}).map((x) => x.value).sort((a, b) => a.name.localeCompare(b.name)));
}

/** The ready-made timers they don't have yet, by name. */
export const startersFor = (mine: readonly Pick<Timer, 'name'>[]) => TIMER_STARTERS.filter((s) => !mine.some((t) => t.name.toLowerCase() === s.name.toLowerCase()));

export type VoiceState = 'ready' | 'none' | 'starting';
/** How long the phone's voice takes to answer, and how often it is asked. */
const ASK_MS = 500;

/**
 * Whether this phone can say the words offline. Asked again when the app comes back to the front: a voice
 * may have been installed in the phone's settings meanwhile.
 */
export function useVoice(): VoiceState {
  const [state, setState] = useState<VoiceState>('starting');
  useEffect(() => {
    if (!WorkoutAlert) return setState('none');
    let id: ReturnType<typeof setTimeout> | undefined;
    const ask = () => {
      const now = WorkoutAlert!.voice();
      setState(now);
      if (now === 'starting') id = setTimeout(ask, ASK_MS);
    };
    // The first question wakes the voice; its answer is an old one.
    const wake = () => {
      clearTimeout(id);
      WorkoutAlert!.voice();
      id = setTimeout(ask, ASK_MS);
    };
    wake();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && wake());
    return () => {
      clearTimeout(id);
      sub.remove();
    };
  }, []);
  return state;
}
