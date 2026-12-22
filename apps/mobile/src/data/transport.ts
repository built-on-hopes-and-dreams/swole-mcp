/**
 * The engine's server (build spec §5): the sync endpoints and the catalogue releases, through the
 * app's one API client (a 401 signs out there; an `ApiError` carries the status and the API's code,
 * which the engine reads as a TransportError). A server-only command is a pushed mutation too
 * (engine.online). Each call passes on the engine's signal to fetch, so a call the engine ends
 * (its user's data closing, or no answer in time) is aborted, not left to run.
 */
import { z } from 'zod';
import {
  exerciseReleaseSchema,
  foodReleaseSchema,
  syncPullResponseSchema,
  syncPushResponseSchema,
  syncSnapshotResponseSchema,
} from '@swole/shared';
import { api, json } from '../api/client';
import type { CatalogRelease } from './catalog';
import type { SyncTransport } from './engine';

const registered = z.object({ clientId: z.uuid(), lastMutationId: z.int() });
const RELEASES = { exercises: exerciseReleaseSchema, foods: foodReleaseSchema } as const;

export const apiTransport: SyncTransport = {
  register: (body, { signal }) => api('/v1/sync/register', registered, { ...json('POST', body), signal }),
  push: (body, { signal }) => api('/v1/sync/push', syncPushResponseSchema, { ...json('POST', body), signal }),
  pull: ({ clientId, cursor }, { signal }) => api(`/v1/sync/pull?clientId=${clientId}&cursor=${cursor}`, syncPullResponseSchema, { signal }),
  snapshot: ({ table, after, s }, { signal }) =>
    api(
      `/v1/sync/snapshot?table=${encodeURIComponent(table)}${after ? `&after=${encodeURIComponent(JSON.stringify(after))}` : ''}${s != null ? `&s=${s}` : ''}`,
      syncSnapshotResponseSchema,
      { signal },
    ),
  catalog: async (domain, since, { signal }) => (await api(`/v1/catalog/${domain}?since=${since}`, RELEASES[domain], { signal })) as unknown as CatalogRelease,
};
