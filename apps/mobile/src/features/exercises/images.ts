import { EXERCISE_IMAGE_BUCKET } from '@swole/shared';

/**
 * A catalogue photo's address: the public `exercise-images` bucket of the app's Supabase project,
 * where scripts/catalog/images.ts mirrors them (design doc: images move to Supabase Storage).
 * Loaded when the exercise is first opened and cached on disk by expo-image. `base` is the
 * project URL (env.supabaseUrl).
 */
export function exerciseImageUrl(imagePath: string | null, base: string): string | null {
  if (!imagePath) return null;
  return `${base.replace(/\/+$/, '')}/storage/v1/object/public/${EXERCISE_IMAGE_BUCKET}/${encodeURIComponent(imagePath)}`;
}
