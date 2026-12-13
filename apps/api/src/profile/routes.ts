import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import {
  isProfileComplete,
  profileUpdateSchema,
  usernameSchema,
  type ApiError,
  type MeResponse,
  type UsernameAvailability,
} from '@swole/shared';
import type { AuthClaims } from '../auth/verify.js';
import { StoreError, toProfile, type ProfilePatch, type ProfileRow, type ProfileStore } from './store.js';

const fail = (reply: FastifyReply, status: number, body: ApiError) => reply.code(status).send(body);

const toMe = (claims: AuthClaims, row: ProfileRow | null, store: ProfileStore): MeResponse => ({
  id: claims.sub,
  email: claims.email ?? null,
  providers: claims.app_metadata?.providers ?? [],
  createdAt: row?.created_at ?? new Date(0).toISOString(),
  profile: toProfile(row, store.avatarUrl),
});

/** GET /me, PATCH /me/profile, GET /usernames/:username. Mounted inside the protected scope. */
export const profileRoutes =
  (store: ProfileStore): FastifyPluginAsync =>
  async (app) => {
    app.get('/me', async (req): Promise<MeResponse> => {
      const { claims, token } = req.auth;
      return toMe(claims, await store.load(token, claims.sub), store);
    });

    app.patch('/me/profile', async (req, reply) => {
      const { claims, token } = req.auth;
      const parsed = profileUpdateSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return fail(reply, 400, { error: 'bad_request', code: 'invalid', message: parsed.error.issues[0]?.message ?? 'Invalid profile' });
      }
      const u = parsed.data;
      if (Object.keys(u).length === 0) return fail(reply, 400, { error: 'bad_request', code: 'empty', message: 'Nothing to update' });

      const current = await store.load(token, claims.sub);
      if (!current) return fail(reply, 404, { error: 'not_found', message: 'Profile not found' });

      if (u.username !== undefined && current.username !== null && u.username !== current.username) {
        return fail(reply, 409, { error: 'conflict', code: 'username_locked', message: 'Username cannot be changed' });
      }
      if (u.avatarPath && !u.avatarPath.startsWith(`${claims.sub}/`)) {
        return fail(reply, 400, { error: 'bad_request', code: 'invalid', message: 'Avatar must be in your own folder' });
      }

      const patch: ProfilePatch = {};
      if (u.username !== undefined && current.username === null) patch.username = u.username;
      if (u.displayName !== undefined) patch.display_name = u.displayName;
      if (u.avatarPath !== undefined) patch.avatar_path = u.avatarPath;
      if (u.birthDate !== undefined) patch.birth_date = u.birthDate;
      if (u.sex !== undefined) patch.sex = u.sex;
      if (u.statureM !== undefined) patch.stature_m = u.statureM;
      if (u.bodyMassKg !== undefined) patch.body_mass_kg = u.bodyMassKg;
      if (u.units !== undefined) patch.units = u.units;

      if (u.completeOnboarding && !current.onboarded_at) {
        const merged = toProfile({ ...current, ...patch }, store.avatarUrl);
        if (!isProfileComplete(merged)) {
          return fail(reply, 400, { error: 'bad_request', code: 'profile_incomplete', message: 'Finish every step first' });
        }
        patch.onboarded_at = new Date().toISOString();
      }

      // Idempotent no-op (e.g. a retried request): answer with the current state.
      const row = Object.keys(patch).length ? await store.update(token, claims.sub, patch).catch((e: unknown) => e) : current;
      if (row instanceof StoreError) {
        const status = row.kind === 'username_taken' || row.kind === 'username_locked' ? 409 : 400;
        return fail(reply, status, { error: status === 409 ? 'conflict' : 'bad_request', code: row.kind, message: row.message });
      }
      if (row instanceof Error) throw row;

      // Replaced or removed picture: delete the old file after the row points elsewhere.
      if (patch.avatar_path !== undefined && current.avatar_path && current.avatar_path !== patch.avatar_path) {
        store.removeAvatar(token, current.avatar_path).catch((err) => req.log.warn({ err }, 'old avatar not removed'));
      }
      return toMe(claims, row as ProfileRow, store);
    });

    app.get<{ Params: { username: string } }>('/usernames/:username', async (req): Promise<UsernameAvailability> => {
      const parsed = usernameSchema.safeParse(req.params.username);
      if (!parsed.success) return { username: req.params.username, available: false, reason: 'invalid' };
      const available = await store.usernameAvailable(req.auth.token, parsed.data);
      return available ? { username: parsed.data, available } : { username: parsed.data, available, reason: 'taken' };
    });
  };
