/**
 * The sleep screens' reads, from the phone's mirror and kept live (an agent's night or check-in over
 * MCP shows at once, X-5): every figure through `list_sleep` (the shared handler), a night's stages and
 * the check-in as aggregates, the data sources for the source line.
 */
import { addDays, manualPrefill, sleepBlockOf } from '@swole/shared';
import { useAggregate, useLocal, useRows } from '../../data/hooks';
import { useQuery } from '../../data/query';
import { useUserScope } from '../../user/UserScope';

export const SESSION_TABLES = ['sleep_sessions', 'sleep_segments', 'sleep_session_vitals', 'sleep_session_tags'] as const;
export const CHECKIN_TABLES = ['sleep_checkins', 'sleep_checkin_tags'] as const;

/** list_sleep for one day: its nights and every figure over time ending that day. */
export function useSleepDay(day: string) {
  const { engine } = useUserScope();
  return useQuery(engine, 'list_sleep', { fromDay: day, toDay: day });
}

/** How many nights the sleep page draws side by side. */
const NIGHTS = 7;

/** How long each of the last nights up to `day` was, naps included; null where nothing was recorded. */
export function useNights(day: string): { day: string; totalSleepS: number | null }[] {
  const { engine } = useUserScope();
  const from = addDays(day, 1 - NIGHTS);
  const read = useQuery(engine, 'list_sleep', { fromDay: from, toDay: day }).data;
  const by = new Map(read?.days.map((d) => [d.day, d.totalSleepS]));
  return Array.from({ length: NIGHTS }, (_, i) => {
    const d = addDays(from, i);
    return { day: d, totalSleepS: by.get(d) ?? null };
  });
}

/** One night with its segments (the hypnogram), or null. */
export function useSleepSession(id: string | null) {
  const { engine } = useUserScope();
  return useAggregate(engine, 'sleep_session', id ? { id } : null, SESSION_TABLES);
}

export function useCheckin(day: string) {
  const { engine } = useUserScope();
  return useAggregate(engine, 'sleep_checkin', { day }, CHECKIN_TABLES);
}

/** Where each source's data came from, by id: "Manual entry", the app's label for an imported source. */
export function useSourceLabels(): Map<string, string> {
  const { engine } = useUserScope();
  const rows = useRows(engine, 'data_sources', {}, [['seq', 'asc']]);
  return new Map(rows.map((r) => [String(r.id), r.kind === 'manual' ? 'Manual entry' : String(r.label)]));
}

/**
 * The manual sheet's prefill (2.14): the median sleep start and end of the last 14 manual nights,
 * minutes after local midnight, or null before the first.
 */
export function useManualPrefill(): { startMin: number; endMin: number } | null {
  const { engine } = useUserScope();
  return useLocal(engine, ['sleep_sessions', 'sleep_segments', 'data_sources'], () => {
    const manual = new Set(engine.read('data_sources', { kind: 'manual' }).map((r) => String(r.id)));
    if (!manual.size) return null;
    // A few more than the window: a nap or a staged night among them isn't a manual night.
    const recent = engine.aggregates('sleep_session', { source_id: { in: [...manual] } }, [['end_at', 'desc']], { limit: 60 });
    return manualPrefill(recent.map((s) => sleepBlockOf(s.value, manual)).filter((b) => b.isMain));
  });
}
