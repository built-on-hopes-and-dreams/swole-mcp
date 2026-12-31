import { useCallback, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { PhoneClock } from '../../modules/phone-clock';
import { clockText } from '../features/lifestyle/time';
import { clockLabel } from './clockText';
import { shortDate } from './dates';

/**
 * How this phone shows clock times: its own 12- or 24-hour setting, read again whenever the app comes
 * to the front (the setting is changed outside it). Every time on screen goes through `useClock`, and the
 * time wheels ask `useIs24Hour`, so they never disagree. Stored times stay "HH:MM".
 */
let h24 = PhoneClock.is24Hour();
const listeners = new Set<() => void>();
AppState.addEventListener('change', (s) => {
  if (s !== 'active') return;
  h24 = PhoneClock.is24Hour();
  listeners.forEach((changed) => changed());
});
const subscribe = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};

export const useIs24Hour = (): boolean => useSyncExternalStore(subscribe, () => h24);

/** Formats a moment as this phone shows times: "31 Dec, 9:10 PM". */
export function useMoment(): (iso: string) => string {
  const clock = useClock();
  return useCallback((iso) => {
    const d = new Date(iso);
    return `${shortDate(d)}, ${clock(clockText(d.getHours() * 60 + d.getMinutes()))}`;
  }, [clock]);
}

/** Formats an "HH:MM" as this phone shows times. */
export function useClock(): (hhmm: string) => string {
  const is24 = useIs24Hour();
  return useCallback((hhmm) => clockLabel(hhmm, is24), [is24]);
}
