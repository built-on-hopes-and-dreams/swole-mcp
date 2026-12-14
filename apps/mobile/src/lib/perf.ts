/**
 * Dev-only timings for things a user feels as lag (a set's tick, a screen opening). Lines go to
 * the JS log as "[perf] <what> <ms> ms", so `adb logcat -s ReactNativeJS` shows them. No-ops in
 * release builds.
 */
const starts = new Map<string, number>();

/** Starts (or restarts) a timing. */
export function perfStart(key: string): void {
  if (__DEV__) starts.set(key, performance.now());
}

/** Logs the time since `perfStart(key)`. `end` stops the timing; otherwise later laps can follow. */
export function perfLap(key: string, what: string, end = false): void {
  if (!__DEV__) return;
  const t0 = starts.get(key);
  if (t0 === undefined) return;
  if (end) starts.delete(key);
  console.log(`[perf] ${what} ${Math.round(performance.now() - t0)} ms`);
}
