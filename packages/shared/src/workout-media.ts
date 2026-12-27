/**
 * Photos and videos of a workout (ADR 0088): the user's own pictures of a set, an exercise or the whole
 * workout. The row says what it is and where it belongs; the bytes sit in the private bucket and are
 * read through its policy, never by a public address.
 */
import { z } from 'zod';

export const WORKOUT_MEDIA_BUCKET = 'workout-media';

export const WORKOUT_MEDIA = {
  /** A workout holds at most this many. */
  perWorkout: 12,
  /** A photo's long side: sharp on a phone held close, about 400 KB. */
  photoPx: 1600,
  photoQuality: 0.8,
  /** What lists and strips show. */
  thumbPx: 480,
  thumbQuality: 0.7,
  /** The longest video, s: one long set with its set-up. */
  videoSec: 60,
  /** A video this much longer is kept whole: a camera stops a little past its minute. */
  videoSlackMs: 1000,
  /** A video's short side and bit rate: 720p at 2.5 Mbit/s, about 19 MB a minute. */
  videoPx: 720,
  videoBitrate: 2_500_000,
} as const;

export const WORKOUT_MEDIA_KINDS = ['photo', 'video'] as const;
export type WorkoutMediaKind = (typeof WORKOUT_MEDIA_KINDS)[number];
/** Who sees one: everyone the workout (or a post of it) is shared with, or only its owner. */
export const WORKOUT_MEDIA_AUDIENCES = ['workout', 'only_me'] as const;
export type WorkoutMediaAudience = (typeof WORKOUT_MEDIA_AUDIENCES)[number];

export interface WorkoutMedia {
  id: string;
  workoutId: string;
  /** Null: of the whole workout. */
  exerciseInstanceId: string | null;
  /** Null: of the whole exercise. */
  setId: string | null;
  kind: WorkoutMediaKind;
  width: number;
  height: number;
  /** A video's length; null for a photo. */
  durationMs: number | null;
  audience: WorkoutMediaAudience;
  createdAt: string;
  /** When its file reached the bucket; null while it is only on the phone that took it. */
  uploadedAt: string | null;
}

/** One as a post carries it to someone who may see it. */
export const sharedMediaSchema = z.object({
  id: z.uuid(),
  exerciseInstanceId: z.uuid().nullable(),
  setId: z.uuid().nullable(),
  kind: z.enum(WORKOUT_MEDIA_KINDS),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  durationMs: z.number().int().positive().nullable(),
});
export type SharedMedia = z.infer<typeof sharedMediaSchema>;

/** Where one's files are in the bucket (the storage policy reads the owner and id from the name). */
export const workoutMediaPath = (owner: string, id: string, file: WorkoutMediaKind | 'thumb'): string => `${owner}/${id}${file === 'thumb' ? '-thumb.jpg' : file === 'photo' ? '.jpg' : '.mp4'}`;
