// The signed-in user's own profile for GET /me: the profile aggregate and the latest weight and height
// (body measurements, ADR 0073), read as the user's app under RLS.
import { randomUUID } from 'node:crypto';
import { profileView, type ProfileData } from '@swole/shared';
import type { Db } from '../db/client.js';
import { PgTx } from '../db/pg-tx.js';
import { appActor, readUnit } from '../db/unit.js';

export interface ProfileStore {
  me(user: string): Promise<{ profile: ProfileData; bodyMassKg: number | null; statureM: number | null } | null>;
  usernameAvailable(username: string): Promise<boolean>;
  avatarUrl(path: string): string;
}

export const AVATAR_BUCKET = 'avatars';
export const avatarUrlOf = (supabaseUrl: string) => (path: string) => `${supabaseUrl}/storage/v1/object/public/${AVATAR_BUCKET}/${path}`;

export const pgProfileStore = (db: () => Db, supabaseUrl: string): ProfileStore => ({
  async me(user) {
    const a = appActor(user);
    return readUnit(db(), a, async (sql) => {
      const tx = new PgTx(sql, user, new Date().toISOString(), randomUUID(), { kind: 'app', id: user, name: 'app', scopes: [] });
      const [p] = await sql`select 1 from app.profiles where owner_id = ${user}`;
      if (!p) return null;
      const v = await profileView(tx);
      return { profile: v.profile, bodyMassKg: v.bodyMassKg, statureM: v.statureM };
    });
  },
  async usernameAvailable(username) {
    const [r] = await db()<{ ok: boolean }[]>`select app.username_available(${username}) as ok`;
    return r!.ok;
  },
  avatarUrl: avatarUrlOf(supabaseUrl),
});
