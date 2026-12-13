import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { decode } from 'base64-arraybuffer';
import {
  meResponseSchema,
  resolveUnits,
  usernameAvailabilitySchema,
  usernameSchema,
  type MeResponse,
  type Profile,
  type ProfileUpdate,
  type ResolvedUnits,
} from '@swole/shared';
import { api, json } from '../../api/client';
import { supabase } from '../../auth/supabase';
import { meQueryKey, useMe } from '../../user/me';

/**
 * Profile writes. All of them go through one mutation *scope* so they run strictly in order
 * (https://tanstack.com/query/latest/docs/framework/react/guides/mutations#mutation-scopes):
 * an optimistic "units" save can never land after a later "finish onboarding".
 *
 * `optimistic` is applied to the cached /me immediately (zero-lag, ADR 0003) and rolled back if
 * the server says no. The server's answer then replaces the cache.
 */
/** Shared key so screens can read the latest save's state (e.g. the hub shows a failed save). */
export const profileMutationKey = ['profile', 'update'] as const;

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: profileMutationKey,
    scope: { id: 'profile' },
    mutationFn: ({ patch }: { patch: ProfileUpdate; optimistic?: Partial<Profile> }) =>
      api('/me/profile', meResponseSchema, json('PATCH', patch)),
    onMutate: async ({ optimistic }) => {
      if (!optimistic) return { previous: undefined };
      await qc.cancelQueries({ queryKey: meQueryKey });
      const previous = qc.getQueryData<MeResponse>(meQueryKey);
      if (previous) qc.setQueryData<MeResponse>(meQueryKey, { ...previous, profile: { ...previous.profile, ...optimistic } });
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(meQueryKey, ctx.previous);
    },
    onSuccess: (me) => qc.setQueryData(meQueryKey, me),
  });
}

/** The signed-in profile (only rendered under the profile gate, so data is present). */
export function useProfile(): { me: MeResponse; profile: Profile; units: ResolvedUnits } {
  const { data } = useMe();
  if (!data) throw new Error('useProfile must be used under the profile gate');
  return { me: data, profile: data.profile, units: resolveUnits(data.profile.units) };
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
  if (error) throw new Error(error.message);
  return path;
}
