// Stands in for src/user/UserScope.tsx in render tests: the real one opens the user's files, the
// live channel and the query cache. A test sets the scope's engine.
import type { Engine } from '../../src/data/engine';

export const scope: { engine: Engine | null } = { engine: null };
export const useUserScope = () => {
  if (!scope.engine) throw new Error('set scope.engine first');
  return { engine: scope.engine };
};
