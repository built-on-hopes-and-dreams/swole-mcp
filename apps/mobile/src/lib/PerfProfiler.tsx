import { Profiler, type ReactNode } from 'react';

/** Renders slower than one frame are logged; faster ones are noise. */
const SLOW_MS = 16;

/**
 * Dev-only: logs "[perf] render <id> <mount|update> <ms> ms" when React spends more than a frame
 * rendering this subtree (lib/perf.ts has the rest). Nested profilers each log their own part.
 * Release builds render the children as they are.
 */
export function PerfProfiler({ id, children }: { id: string; children: ReactNode }) {
  if (!__DEV__) return children;
  return (
    <Profiler
      id={id}
      onRender={(name, phase, actual) => {
        if (actual > SLOW_MS) console.log(`[perf] render ${name} ${phase} ${Math.round(actual)} ms`);
      }}
    >
      {children}
    </Profiler>
  );
}
