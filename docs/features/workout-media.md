# Photos and videos of a workout

**Status:** done (branch claude/workout-media), needs a new build
**Owner area:** mobile | api | shared | db

## What
Take, record or choose photos and videos for a set, an exercise or the whole workout, see them on the cards, in history and on the recap, and share them with the workout. Any one can be kept to Only me.

## Where
- mobile: `apps/mobile/src/features/media/*` (`service.ts` the phone's side, `queue.ts` uploads, `AddMedia.tsx` the buttons and blocks, `MediaStrip.tsx` the strips and what a post shows, `TrimSheet.tsx`), full screen `src/app/(app)/(main)/workout/media.tsx`, `modules/video-prep`, resumable uploads `src/lib/storage/tus.ts` (progress photos use them too)
- shared: `packages/shared/src/workout-media.ts` (limits, paths), `commands/workout-media.ts`, `FeedItem.media`
- db: `supabase/migrations/20261227130000_workout_media.sql` (table, bucket, who may open a file, `social_items`)
- checked on a phone by `scripts/device/media.mjs` (round `media`)

## Decisions
- ADR 0088.

## Gotchas
- `modules/video-prep` names the Media3 version `expo-video` uses: raise both together.
- Android may end the app while the camera or gallery is open. What it was opened for is kept in a draft, and the next start adds the pick (`PickedWhileClosed`), asking for the minute of a long video as usual.
- The queue holds still while any workout is running, so in a test finish it first.
- A job knows whether its row was written (`added`): at the start of the app, `sweep` removes files and jobs that never became one.
- The sheet of a set closes before one opens full screen: sheets are drawn over every page.
