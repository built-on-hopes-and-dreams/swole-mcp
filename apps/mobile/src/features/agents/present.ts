import { AGENT_RECENT_CHANGES, AGENT_SCOPES, SCOPE_LABELS, commandByName, type AgentScope, type AggregateName, type ChangeSummary } from '@swole/shared';

/** What each kind of document (an aggregate) is called in a change line. */
const ENTITY_NAMES: Record<AggregateName, string> = {
  workout: 'workout',
  template: 'template',
  routine: 'routine',
  exercise: 'exercise',
  exercise_preference: 'exercise settings',
  share: 'share',
  workout_media: 'workout photo',
  profile: 'profile',
  privacy: 'privacy settings',
  food: 'food',
  saved_meal: 'saved meal',
  daily_stack: 'daily stack',
  food_entry: 'food entry',
  nutrition_plan: 'targets',
  day_status: 'day',
  water_entry: 'water',
  meal_slot: 'meal slot',
  body_fat_reading: 'body-fat reading',
  body_measurement: 'measurement',
  cycle_marker: 'cycle marker',
  body_photo: 'progress photo',
  sleep_session: 'sleep',
  sleep_checkin: 'check-in',
  lifestyle_settings: 'lifestyle settings',
  timer: 'timer',
};
/** The same, when the change kept no name for it. */
const UNNAMED: Record<AggregateName, string> = {
  workout: 'a workout',
  template: 'a template',
  routine: 'a routine',
  exercise: 'an exercise',
  exercise_preference: 'exercise settings',
  share: 'a share',
  workout_media: 'a workout photo',
  profile: 'your profile',
  privacy: 'your privacy settings',
  food: 'a food',
  saved_meal: 'a saved meal',
  daily_stack: 'a daily stack',
  food_entry: 'a food entry',
  nutrition_plan: 'your targets',
  day_status: 'a day',
  water_entry: 'water',
  meal_slot: 'a meal slot',
  body_fat_reading: 'a body-fat reading',
  body_measurement: 'a measurement',
  cycle_marker: 'a cycle marker',
  body_photo: 'a progress photo',
  sleep_session: 'a sleep',
  sleep_checkin: 'a check-in',
  lifestyle_settings: 'your lifestyle settings',
  timer: 'a timer',
};
const ACTION_NAMES = { created: 'Added', changed: 'Changed', deleted: 'Deleted', restored: 'Restored' } as const;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", then the date. */
export function agoLabel(iso: string | null, now: number): string {
  if (!iso) return 'never';
  const at = Date.parse(iso);
  const d = Math.max(0, now - at);
  if (d < MIN) return 'just now';
  if (d < HOUR) return `${Math.floor(d / MIN)} min ago`;
  if (d < DAY) return `${Math.floor(d / HOUR)} h ago`;
  if (d < 2 * DAY) return 'yesterday';
  if (d < 7 * DAY) return `${Math.floor(d / DAY)} days ago`;
  const date = new Date(at);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The write permissions it holds, in the order the consent page shows them; read is implied. */
export function scopeSummary(scopes: readonly AgentScope[], permissionsSet = true): string {
  if (!permissionsSet) return 'No access yet: choose what it may do';
  const writes = AGENT_SCOPES.filter((s) => s !== 'read' && scopes.includes(s));
  if (writes.length === 0) return 'Read only';
  return `Read · ${writes.map((s) => SCOPE_LABELS[s].label.toLowerCase()).join(' · ')}`;
}

export interface ChangeLine {
  id: string;
  /** The tool it called, as the agent saw it ("Create a template"). */
  title: string;
  /** One line per document: "Added template Push day". */
  documents: string[];
  undone: boolean;
  /** An undo of another change can't itself be undone (ADR 0026). */
  canUndo: boolean;
}

export function changeLine(c: ChangeSummary): ChangeLine {
  return {
    id: c.id,
    title: commandByName(c.command)?.title ?? c.command,
    documents: c.documents.map((d) => {
      const e = d.entity as AggregateName;
      return d.name ? `${ACTION_NAMES[d.action]} ${ENTITY_NAMES[e] ?? d.entity} ${d.name}` : `${ACTION_NAMES[d.action]} ${UNNAMED[e] ?? d.entity}`;
    }),
    undone: c.undoneAt !== null,
    canUndo: c.undoneAt === null && c.undoes === null && c.documents.length > 0,
  };
}

/** Plain words for why an undo didn't go through (the API's command errors, ADR 0026). */
/**
 * Whether to offer older changes. The agents list brings at most AGENT_RECENT_CHANGES, so fewer
 * means that's all of them; once a page is loaded, its cursor says (`hasNext`, null before).
 */
export function mayHaveOlder(recentCount: number, hasNext: boolean | null): boolean {
  if (recentCount < AGENT_RECENT_CHANGES) return false;
  return hasNext ?? true;
}

export function undoErrorMessage(code: string | undefined, fallback: string): string {
  switch (code) {
    case 'conflict':
      return 'Something it changed was edited again since, so it was left as it is. Fix it by hand.';
    case 'in_progress':
      return 'That workout is running on this phone. Finish it first, then undo.';
    case 'not_found':
      return 'That change is no longer on record.';
    case 'internal':
      return "Swole couldn't finish the undo. If the change below doesn't show as undone, try again.";
    default:
      return fallback;
  }
}
