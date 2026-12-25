import { useQuery } from '@tanstack/react-query';
import { meResponseSchema } from '@swole/shared';
import { api } from '../api/client';

export const meQueryKey = ['me'] as const;

/**
 * The signed-in user's profile. Renders from the per-user cache instantly; refetches on start
 * and focus. A 401 here asks for a new token (see api/request.ts).
 */
export const useMe = () =>
  useQuery({
    queryKey: meQueryKey,
    queryFn: () => api('/me', meResponseSchema),
  });
