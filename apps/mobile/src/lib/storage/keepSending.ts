import { AppState } from 'react-native';
import { EngineStoppedError } from '../../data/engine';
import { onReconnect } from '../connection';

/** Waits between upload retries after a failure, seconds: the last repeats. */
const RETRY_WAITS_S = [5, 30, 120, 600] as const;

/** Runs an upload queue now, on each return to the app, on each new connection, and after failures (growing waits). */
export function keepSending(run: () => Promise<string>): { go: () => void; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  let turn = 0;
  /** The connection became a new one under a run, which may have been stuck on the old. */
  let fresh = false;
  let stopped = false;
  const unplan = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const go = () => {
    if (stopped) return;
    unplan();
    const mine = ++turn;
    void run().then(
      (r) => {
        // Asked again meanwhile, which joined the same run: the last to ask plans what follows.
        if (stopped || mine !== turn) return;
        const goOn = fresh && r === 'waiting';
        fresh = false;
        if (goOn) return go();
        failures = r === 'waiting' ? failures + 1 : 0;
        if (r === 'waiting') timer = setTimeout(go, RETRY_WAITS_S[Math.min(failures, RETRY_WAITS_S.length) - 1]! * 1000);
      },
      (e: unknown) => {
        // The user's data closed under the run (sign-out, ADR 0058): what is left waits for their next sign-in.
        if (!(e instanceof EngineStoppedError)) throw e;
      },
    );
  };
  go();
  const app = AppState.addEventListener('change', (s) => s === 'active' && go());
  const net = onReconnect(() => {
    failures = 0;
    fresh = true;
    go();
  });
  return {
    go,
    stop() {
      stopped = true;
      unplan();
      app.remove();
      net();
    },
  };
}
