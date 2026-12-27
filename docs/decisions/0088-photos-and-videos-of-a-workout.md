# 0088 — Photos and videos of a set, an exercise or a workout

**Date:** 2026-12-27 · **Status:** accepted · **Builds on:** 0008, 0029, 0047, 0085

## Context
"add a feature to attach videos, photos to a set, exercise, or the entire workout, and display them. for example i can show my PR video in a set … and also view them
in completed workouts and share with friends" (the user). Hevy and Strava do the same at workout level (Hevy: three photos, or two and a video; Strava: videos of 30 s).
Progress photos (sealed, health data, never shared) stay a feature of their own; nothing here reads or writes them.

## Decision
- **The row first, the file after.** `app.workout_media` gets its row the moment one is added, by a command like any other, so it shows at once and offline. `uploaded_at` says when its files
  reached the bucket; until then nobody else sees it. A queue (`features/media/queue.ts`) makes a video small and sends the files with Supabase's resumable uploads, and picks up where it stopped.
- **Nothing is made or sent while a workout runs**, and a video being made when one starts is stopped and made again afterwards. Friends see nothing before it ends anyway, and logging stays as quick as without it.
- **What is removed never takes a photo with it.** Its keys to the set and the exercise are `on delete set null`: a removed set leaves its video with the exercise, a removed exercise with the workout. So every
  way a set can go (a swipe, finishing with it undone, an agent's edit) keeps it, with no code of its own. Only deleting it, or its workout, deletes it.
- **Who sees one is decided when it is opened.** The bucket is private and there are no signed links. The storage policy asks `app.can_view_workout_media` each time: the owner; or, for one that is uploaded and
  not `only_me`, whoever may see the finished workout or a live post that covers it (a post of one set opens that set's alone). Unsharing, unfriending or Only me work at once. An agent's token opens nothing.
- **Small files.** A photo is drawn anew at 1600 px, with a 480 px picture for lists; a video is cut to a minute and encoded as 720p H.264 at 2.5 Mbit/s by Android's Media3 Transformer
  (`modules/video-prep`, on the version `expo-video` plays with). About 300 KB and 19 MB a minute. Both are written without the camera's metadata, the place among it. An HDR video becomes an ordinary one, which every phone shows.
- **Copies on the phone.** What isn't uploaded is in the app's own folder. After that it moves to the cache, which Android may empty; the user's own are then read from the bucket like anyone's.
- **Deleting** one removes its files at once. A deleted workout's files wait as long as its change can be undone (90 days, 2 years when an agent deleted it), since an undo brings its rows back; the row coming back cancels that. Deleting the account empties the user's folder.
- At most 12 in a workout, a video at most 60 s; a longer one asks which minute to keep.

## Consequences
- A new synced table: `SYNC_PROTOCOL` 4, so builds before it are asked to update (ADR 0085). Native code: it needs a new build.
- Storage is the limit to watch: Supabase's free plan has 1 GB and 5 GB of downloads a month, about 50 full-minute videos or 3,000 photos. Nothing here needs a paid plan to start.
- A picture a friend's phone already showed stays in that phone's cache after it is unshared, as with any app.
- An agent can't undo a change that touched a row here, as with shares: only the user can, in the app.
- iOS has no encoder module yet: only photos are offered there.
