import { useQuery } from '@tanstack/react-query';
import { meResponseSchema } from '@swole/shared';
import { api } from '../api/client';

export const meQueryKey = ['me'] as const;

/**
 * The signed-in user's profile. Renders from the per-user cache instantly; refetches on start
 * and focus. A 401 here signs the user out (see api/request.ts).
 */
export const useMe = () =>
  useQuery({
    queryKey: meQueryKey,
    queryFn: () => api('/me', meResponseSchema),
    // Restored cache is not re-validated by the fetcher; never let a malformed entry reach the UI.
    select: (data) => (meResponseSchema.safeParse(data).success ? data : undefined),
  });
