import { addDays, type DateKey, type RoutineDay, type RoutineOverview } from '@swole/shared';
import { todayHere } from './form';

/** "Today", "Tomorrow", or "Wed 16 Dec" (with the year when it isn't this year's). */
export function dayLabel(key: DateKey, today: DateKey = todayHere()): string {
  if (key === today) return 'Today';
  if (key === addDays(today, 1)) return 'Tomorrow';
  if (key === addDays(today, -1)) return 'Yesterday';
  const d = new Date(`${key}T12:00:00Z`);
  return d.toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short', year: key.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric', timeZone: 'UTC' });
}

export const templateName = (names: ReadonlyMap<string, string>, id: string) => names.get(id) ?? 'Deleted template';

/** A routine's row line: what's next, or how it went. */
export function nextLabel(o: RoutineOverview, names: ReadonlyMap<string, string>, today?: DateKey): string {
  if (o.state === 'finished') return `Finished · ${o.counts.done} done`;
  if (!o.next) return 'Nothing planned';
  const when = dayLabel(o.next.date, today);
  const name = templateName(names, o.next.templateId);
  if (o.state === 'not-started') return `Starts ${when} · ${name}`;
  return when === 'Today' || when === 'Tomorrow' ? `${when} · ${name}` : `Next ${when} · ${name}`;
}

export const STATUS_TEXT: Record<RoutineDay['status'], string> = { done: 'Done', missed: 'Missed', skipped: 'Skipped', due: 'Due', upcoming: 'Planned' };
