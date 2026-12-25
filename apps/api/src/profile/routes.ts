import type { FastifyPluginAsync } from 'fastify';
import { usernameSchema, type MeResponse, type Profile, type ProfileData, type UsernameAvailability } from '@swole/shared';
import type { AuthClaims } from '../auth/verify.js';
import type { ProfileStore } from './store.js';

export const toProfile = (p: ProfileData | null, body: { bodyMassKg: number | null; statureM: number | null } | null, avatarUrl: (path: string) => string): Profile => ({
  username: p?.username ?? null,
  displayName: p?.displayName ?? null,
  avatarUrl: p?.avatarPath ? avatarUrl(p.avatarPath) : (p?.providerAvatarUrl ?? null),
  birthDate: p?.birthDate ?? null,
  sex: p?.sex ?? null,
  statureM: body?.statureM ?? null,
  bodyMassKg: body?.bodyMassKg ?? null,
  units: p?.units ?? null,
  onboardedAt: p?.onboardedAt ?? null,
});

const toMe = (claims: AuthClaims, me: Awaited<ReturnType<ProfileStore['me']>>, store: ProfileStore): MeResponse => ({
  id: claims.sub,
  email: claims.email ?? null,
  providers: claims.app_metadata?.providers ?? [],
  createdAt: me?.profile.createdAt ?? new Date(0).toISOString(),
  profile: toProfile(me?.profile ?? null, me, store.avatarUrl),
});

/**
 * GET /me and GET /usernames/:username. Mounted inside the protected scope. Profile changes are
 * commands (update_profile, set_username, complete_onboarding, log_weight) pushed by the app.
 */
export const profileRoutes =
  (store: ProfileStore): FastifyPluginAsync =>
  async (app) => {
    app.get('/me', async (req): Promise<MeResponse> => toMe(req.auth.claims, await store.me(req.auth.claims.sub), store));

    app.get<{ Params: { username: string } }>('/usernames/:username', async (req): Promise<UsernameAvailability> => {
      const parsed = usernameSchema.safeParse(req.params.username);
      if (!parsed.success) return { username: req.params.username, available: false, reason: 'invalid' };
      const available = await store.usernameAvailable(parsed.data);
      return available ? { username: parsed.data, available } : { username: parsed.data, available, reason: 'taken' };
    });
  };
