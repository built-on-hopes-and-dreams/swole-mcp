import { createContext, use } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { Engine } from '../data/engine';
import type { Live } from '../data/live';
import type { LiveMarks } from '../data/marks';
import type { ActiveWorkoutStore } from '../features/workout/active';
import type { ExerciseLibrary } from '../features/exercises/library';
import type { TemplateStore } from '../features/templates/templates';
import type { LiveRecords } from '../features/performance/live';
import type { RoutineStore } from '../features/routines/routines';
import type { ShareStore } from '../features/social/shares';

/**
 * "Row-level security" for on-device data: every user gets their own database file and their own
 * query cache. Code below the signed-in layout can only reach the *current* user's scope, and nothing
 * else in the app constructs storage — so one account can never read another's prefs/workouts on a
 * shared device. The files belong to the user data host (data/userData.ts, ADR 0058); the scope is
 * made over them by UserScopeProvider once its lease is ready, and disposed when the lease ends.
 * Logging out closes the files; they stay for that user's next sign-in.
 */
export interface UserScope {
  userId: string;
  queryClient: QueryClient;
  /**
   * The user's data (ADRs 0047–0049): the mirror in `user-<id>.rel.db` with the device catalogue
   * attached, every change a command run here first and synced (docs/features/sync.md).
   */
  engine: Engine;
  /** The user's live channel (ADR 0030): a hint the moment their data changes elsewhere. */
  live: Live;
  /** What agents are editing and just changed, for the screens that show it (ADR 0030). */
  marks: LiveMarks;
  /** Catalogue + the user's own exercises (ADR 0021). */
  library: ExerciseLibrary;
  activeWorkout: ActiveWorkoutStore;
  /** The user's workout templates and the template editor (ADR 0023). */
  templates: TemplateStore;
  /** Medals of the workout in progress, re-ranked as sets are ticked (ADR 0024). */
  liveRecords: LiveRecords;
  /** Workout routines: a plan of templates over the week (ADR 0025). */
  routines: RoutineStore;
  /** The user's posts to friends (ADR 0029). */
  shares: ShareStore;
}

export const UserScopeContext = createContext<UserScope | null>(null);

export function useUserScope(): UserScope {
  const scope = use(UserScopeContext);
  if (!scope) throw new Error('useUserScope must be used inside the signed-in layout');
  return scope;
}
