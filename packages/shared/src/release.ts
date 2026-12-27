/**
 * App releases (ADR 0085): what a new Android build is and what is new in it. The release step writes one
 * `latest.json` beside each build's file (scripts/deploy/release.mjs); the app reads it from there.
 */
import { z } from 'zod';

/** One update's news, in the user's words. `id` goes up by one each time, so an app knows which it already has. */
export const whatsNewEntrySchema = z.strictObject({
  id: z.int().min(1),
  date: z.iso.date(),
  items: z.array(z.string().min(3).max(140)).min(1).max(8),
});
export type WhatsNewEntry = z.infer<typeof whatsNewEntrySchema>;

export const appReleaseSchema = z.object({
  platform: z.literal('android'),
  /** Android's version code: a higher one is newer. */
  build: z.int().min(1),
  version: z.string().min(1).max(40),
  /** The sync protocol this build speaks (SYNC_PROTOCOL): whether it helps a phone the server is too new for. */
  protocol: z.int().min(1),
  publishedAt: z.iso.datetime(),
  apk: z.object({
    url: z.url({ protocol: /^https?$/ }),
    size: z.int().min(1),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  }),
  /** Newest first. */
  whatsNew: z.array(whatsNewEntrySchema).min(1),
});
export type AppRelease = z.infer<typeof appReleaseSchema>;

/** Every call the app makes says which protocol it speaks, in this header. */
export const PROTOCOL_HEADER = 'Swole-Protocol';
/** 426: the app is too old for this server, and only an update helps. */
export const UPGRADE_REQUIRED = 'upgrade_required';
/** 503: the app is newer than the server, which is about to be updated. */
export const SERVER_BEHIND = 'server_behind';
