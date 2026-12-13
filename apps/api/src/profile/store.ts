import type { Profile, Sex, UnitPrefs } from '@swole/shared';
import { unitPrefsSchema } from '@swole/shared';
import { env } from '../env.js';
import { supabaseAsUser } from '../supabase.js';

/** Row of public.profiles (supabase/migrations). Values are SI. */
export interface ProfileRow {
  username: string | null;
  display_name: string | null;
  avatar_path: string | null;
  provider_avatar_url: string | null;
  birth_date: string | null;
  sex: Sex | null;
  stature_m: number | null;
  body_mass_kg: number | null;
  units: UnitPrefs | null;
  onboarded_at: string | null;
  created_at: string;
}
export type ProfilePatch = Partial<Omit<ProfileRow, 'created_at' | 'provider_avatar_url'>>;

export type StoreErrorKind = 'username_taken' | 'username_locked' | 'too_young' | 'invalid';
export class StoreError extends Error {
  constructor(readonly kind: StoreErrorKind, message: string) {
    super(message);
  }
}

/**
 * Persistence for profiles, always acting *as the calling user* (Postgres RLS + DB invariants
 * apply). Injected into the routes so tests run without a database.
 */
export interface ProfileStore {
  load(token: string, userId: string): Promise<ProfileRow | null>;
  update(token: string, userId: string, patch: ProfilePatch): Promise<ProfileRow>;
  usernameAvailable(token: string, username: string): Promise<boolean>;
  /** Best effort: a leftover file only costs storage. */
  removeAvatar(token: string, path: string): Promise<void>;
  avatarUrl(path: string): string;
}

export const AVATAR_BUCKET = 'avatars';

const COLUMNS =
  'username, display_name, avatar_path, provider_avatar_url, birth_date, sex, stature_m, body_mass_kg, units, onboarded_at, created_at';

/** Postgres errors → domain errors (codes: https://www.postgresql.org/docs/current/errcodes-appendix.html). */
function mapPgError(e: { code?: string; message: string }): never {
  if (e.code === '23505') throw new StoreError('username_taken', 'That username is taken');
  if (e.code === '23514' && e.message.includes('username_locked')) throw new StoreError('username_locked', 'Username cannot be changed');
  if (e.code === '23514' && e.message.includes('too_young')) throw new StoreError('too_young', 'You must be 13 or older');
  if (e.code === '23514') throw new StoreError('invalid', e.message);
  throw new Error(e.message);
}

export const supabaseProfileStore: ProfileStore = {
  async load(token, userId) {
    const { data, error } = await supabaseAsUser(token).from('profiles').select(COLUMNS).eq('id', userId).maybeSingle();
    if (error) throw new Error(error.message);
    return data as ProfileRow | null;
  },
  async update(token, userId, patch) {
    const { data, error } = await supabaseAsUser(token).from('profiles').update(patch).eq('id', userId).select(COLUMNS).single();
    if (error) mapPgError(error);
    return data as ProfileRow;
  },
  async usernameAvailable(token, username) {
    const { data, error } = await supabaseAsUser(token).rpc('username_available', { candidate: username });
    if (error) throw new Error(error.message);
    return data === true;
  },
  async removeAvatar(token, path) {
    await supabaseAsUser(token).storage.from(AVATAR_BUCKET).remove([path]);
  },
  avatarUrl(path) {
    // getPublicUrl is a pure string build; done here so the URL host matches this environment.
    return `${env.supabaseUrl}/storage/v1/object/public/${AVATAR_BUCKET}/${path}`;
  },
};

export const toProfile = (row: ProfileRow | null, avatarUrl: (path: string) => string): Profile => ({
  username: row?.username ?? null,
  displayName: row?.display_name ?? null,
  avatarUrl: row?.avatar_path ? avatarUrl(row.avatar_path) : (row?.provider_avatar_url ?? null),
  birthDate: row?.birth_date ?? null,
  sex: row?.sex ?? null,
  statureM: row?.stature_m ?? null,
  bodyMassKg: row?.body_mass_kg ?? null,
  // Stored prefs may predate new quantities/units: re-validate, drop to null if unusable.
  units: row?.units ? (unitPrefsSchema.safeParse(row.units).data ?? null) : null,
  onboardedAt: row?.onboarded_at ?? null,
});
