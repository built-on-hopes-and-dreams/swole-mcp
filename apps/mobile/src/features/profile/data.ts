import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { decode } from 'base64-arraybuffer';
import {
  aggregateTables,
  latestQuery,
  localIsoTime,
  resolveUnits,
  usernameAvailabilitySchema,
  usernameSchema,
  type MeasurementKindId,
  type Profile,
  type ResolvedUnits,
  type UnitPrefs,
} from '@swole/shared';
import { api } from '../../api/client';
import { supabase } from '../../auth/supabase';
import { draftsTable, type Engine } from '../../data/engine';
import { useLocal } from '../../data/hooks';
import { env } from '../../lib/env';
import { useSession } from '../../auth/session';
import { useUserScope } from '../../user/UserScope';

/**
 * The user's profile (ADR 0047): their profile rows and latest weight and height on the phone, so a change
 * from anywhere (a weigh-in an agent logs over MCP, another phone) shows at once; the email is the
 * sign-in's, also on the phone. Every change is a command run here first,
 * but two that wait for the server: the username (unique across accounts) and finishing onboarding.
 */

/** What the profile forms change: the profile's fields and the username. Weight and height are body measurements (ADR 0073). */
export interface ProfileUpdate {
  username?: string;
  displayName?: string;
  avatarPath?: string | null;
  birthDate?: string;
  sex?: NonNullable<Profile['sex']>;
  units?: UnitPrefs;
}

/** Onboarding's last step: who they are, and their first weight and height. */
export interface OnboardingBody {
  birthDate: string;
  sex: NonNullable<Profile['sex']>;
  bodyMassKg: number;
  statureM: number;
}

/** Profile writes share one key, so screens can read the latest save's state (the hub shows a failed save). */
export const profileMutationKey = ['profile', 'update'] as const;

/** Onboarding's units step was saved on this phone (the stored units always have a value). */
const UNITS_CHOSEN = { kind: 'onboarding', id: 'units' } as const;
/** The profile's rows, the body measurements, and the onboarding markers alone among the drafts (an editor's autosave re-renders no profile screen). */
const PROFILE_TABLES = [...aggregateTables('profile'), ...aggregateTables('body_measurement'), draftsTable(UNITS_CHOSEN.kind)];

const avatarUrl = (path: string) => `${env.supabaseUrl}/storage/v1/object/public/${AVATAR_BUCKET}/${path}`;

/** The profile as screens read it, from the phone's rows; null before the first sync brought them. */
export function readProfile(engine: Engine): Profile | null {
  const p = engine.aggregate('profile', {})?.value;
  if (!p) return null;
  const latest = (kind: MeasurementKindId) => {
    const q = latestQuery(kind);
    const [m] = engine.read('body_measurements', q.where, q.order, 1);
    return m ? Number(m.value) : null;
  };
  const unitsChosen = p.onboardedAt != null || engine.drafts.get(UNITS_CHOSEN.kind, UNITS_CHOSEN.id) != null;
  return {
    username: p.username,
    displayName: p.displayName,
    avatarUrl: p.avatarPath ? avatarUrl(p.avatarPath) : p.providerAvatarUrl,
    birthDate: p.birthDate,
    sex: p.sex,
    statureM: latest('height'),
    bodyMassKg: latest('weight'),
    units: unitsChosen ? p.units : null,
    onboardedAt: p.onboardedAt,
  };
}

/** The profile from the phone's rows, kept live; null before the first sync. */
export function useLocalProfile(): Profile | null {
  const { engine } = useUserScope();
  return useLocal(engine, PROFILE_TABLES, () => readProfile(engine));
}

/**
 * The user's username, which is permanent once saved: the one on their row, or the one the server has
 * saved whose row hasn't reached this phone yet. Null while they can still choose. One rule for every
 * form and visit, read from the engine, so leaving a screen or restarting the app never unlocks it.
 */
export function savedUsername(engine: Pick<Engine, 'savedNotShown'>, profile: Pick<Profile, 'username'>): string | null {
  const [waiting] = engine.savedNotShown('set_username') as { username: string }[];
  return profile.username ?? waiting?.username ?? null;
}

/** `savedUsername`, kept live. */
export function useSavedUsername(profile: Profile): string | null {
  const { engine } = useUserScope();
  return useLocal(engine, ['_pending'], () => savedUsername(engine, profile), [profile.username]);
}

/**
 * Runs one profile save as the commands it is made of, in order. The username first and awaited
 * (server-only: unique across accounts): it resolves with the row on the phone.
 */
export function useUpdateProfile({ said = false }: { /** The form waits for it and says a failure itself. */ said?: boolean } = {}) {
  const { engine } = useUserScope();
  return useMutation({
    mutationKey: profileMutationKey,
    scope: { id: 'profile' },
    meta: { said },
    mutationFn: async ({ patch }: { patch: ProfileUpdate }) => {
      const { username, units, ...fields } = patch;
      if (username !== undefined) await engine.online('set_username', { username });
      if (units) engine.drafts.put(UNITS_CHOSEN.kind, UNITS_CHOSEN.id, true);
      const profile = { ...fields, ...(units ? { units } : {}) };
      if (Object.keys(profile).length) await engine.run('update_profile', profile);
    },
  });
}

/**
 * Onboarding's last step: one command that saves its fields and marks onboarding done, all or nothing,
 * and waits for the server. The app opens when the server's row arrives, so nothing the server refuses
 * can open it; a refusal is thrown to the screen, which still holds what was typed.
 */
export function useFinishOnboarding() {
  const { engine } = useUserScope();
  return useMutation({
    mutationKey: profileMutationKey,
    scope: { id: 'profile' },
    meta: { said: true },
    mutationFn: ({ birthDate, sex, bodyMassKg, statureM }: OnboardingBody) => {
      const now = readProfile(engine);
      const typed = [
        { kind: 'weight' as const, value: bodyMassKg, had: now?.bodyMassKg },
        { kind: 'height' as const, value: statureM, had: now?.statureM },
      ];
      return engine.online('complete_onboarding', {
        birthDate,
        sex,
        // The first weight and height; one the account already has is not logged twice.
        measurements: typed.filter((m) => m.value !== m.had).map(({ kind, value }) => ({ kind, value })),
        at: localIsoTime(new Date()),
      });
    },
  });
}

/** The signed-in profile (only rendered under the profile gate, so its row is there). */
export function useProfile(): { profile: Profile; units: ResolvedUnits } {
  const profile = useLocalProfile();
  const units = useMemo(() => resolveUnits(profile?.units ?? null), [profile?.units]);
  if (!profile) throw new Error('useProfile must be used under the profile gate');
  return { profile, units };
}

/** The address they sign in with. */
export const useEmail = (): string | null => useSession((s) => s.user?.email ?? null);

/** The year the account was made. */
export function useMemberSince(): number {
  const { engine } = useUserScope();
  return useLocal(engine, ['profiles'], () => new Date(engine.aggregate('profile', {})!.value.createdAt).getFullYear());
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export type UsernameStatus =
  | { state: 'idle' }
  | { state: 'invalid'; message: string }
  | { state: 'checking' }
  | { state: 'available'; username: string }
  | { state: 'taken' }
  | { state: 'unknown' }; // offline: let the server decide on submit

/** Live username validation: format locally on every keystroke, availability debounced. */
export function useUsernameStatus(raw: string, enabled: boolean): UsernameStatus {
  const parsed = usernameSchema.safeParse(raw);
  const candidate = parsed.success ? parsed.data : null;
  const debounced = useDebounced(candidate, 350);
  const q = useQuery({
    queryKey: ['username', debounced],
    queryFn: () => api(`/usernames/${encodeURIComponent(debounced!)}`, usernameAvailabilitySchema),
    enabled: enabled && !!debounced,
    staleTime: 10_000,
    gcTime: 60_000,
    retry: false,
  });
  if (!enabled || raw.trim() === '') return { state: 'idle' };
  if (!parsed.success) return { state: 'invalid', message: parsed.error.issues[0]?.message ?? 'Invalid username' };
  if (debounced !== candidate || q.isFetching) return { state: 'checking' };
  if (q.data) return q.data.available ? { state: 'available', username: q.data.username } : { state: 'taken' };
  return q.isError ? { state: 'unknown' } : { state: 'checking' };
}

export const AVATAR_BUCKET = 'avatars';
const AVATAR_SIZE = 512;

/**
 * Resize on device (512² JPEG ≈ 40–80 KB) and upload straight to Storage as the user — bytes never
 * pass through our API. Each upload gets a fresh random path so no cache can serve a stale
 * picture; the API deletes the previous file once the profile points at the new one.
 * Upload body per https://supabase.com/docs/reference/javascript/storage-from-upload (ArrayBuffer from base64).
 */
export async function uploadAvatar(userId: string, localUri: string): Promise<string> {
  // The picker already cropped it square; keep the ratio either way.
  const context = ImageManipulator.manipulate(localUri).resize({ width: AVATAR_SIZE, height: null });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.82, base64: true });
  if (!saved.base64) throw new Error('Could not read the picture');
  const path = `${userId}/${Crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(AVATAR_BUCKET).upload(path, decode(saved.base64), {
    contentType: 'image/jpeg',
    cacheControl: '31536000', // immutable: a new picture always gets a new path
  });
  // Storage's own error for a call that never got through has no status.
  if (error) throw Object.assign(new Error(error.message), { status: Number((error as { statusCode?: string }).statusCode) || 0 });
  return path;
}
