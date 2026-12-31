// Stands in for src/user/UserScope.tsx in render tests: the real one opens the user's files, the
// live channel and the query cache. A test sets the scope's engine, and the live marks when the
// screen shows them (an agent's change lighting a row).
import type { Engine } from '../../src/data/engine';
import type { ExerciseLibrary } from '../../src/features/exercises/library';
import type { LiveMarks } from '../../src/data/marks';
import { createContext } from 'react';
import type { UserScope } from '../../src/user/UserScope';

/** The real provider (user/ScopeProvider.tsx) puts the scope here; tests read it with `use`. */
export const UserScopeContext = createContext<UserScope | null>(null);

export const scope: { engine: Engine | null; marks: LiveMarks | null; library: Pick<ExerciseLibrary, 'get'> } = { engine: null, marks: null, library: { get: () => undefined } };
export const useUserScope = () => {
  if (!scope.engine) throw new Error('set scope.engine first');
  return { engine: scope.engine, marks: scope.marks!, library: scope.library };
};
