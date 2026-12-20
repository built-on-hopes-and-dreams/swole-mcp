# Body (weight, measurements, body fat, cycle, photos)

**Status:** in progress (P2-C screens done; Health Connect import, Progress sections and dashboard marks are P2-D)
**Owner area:** mobile, shared

## What
Weigh in in a few taps and see the smoothed trend, the weekly rate with its range (14 or 28 days) and the change over the current phase; log tape measurements by site with pictures; log body fat with its method, see lean and fat mass and save a US Navy estimate; mark period days to shade the weight chart; take progress photos that are sealed on the phone, compare them side by side or with a slider, and share one on purpose.

## Where
- mobile routes `apps/mobile/src/app/(app)/(main)/body/`: `index` (Body), `weigh`, `fat` (drawers), `measure`, `photos`, `camera`, `photo`, `compare`, `photo-key` (recovery phrase); `profile/sites`, rows in `profile/lifestyle`.
- mobile features `apps/mobile/src/features/body/` (`BodyParts.tsx`, `CycleMarks.tsx`, `format.ts`, `hooks.ts`, `rounds.ts`), `features/photos/` (`crypto.ts`, `phrase.ts` + `wordlist.ts`, `jpeg.ts`, `store.ts`, `queue.ts`, `service.ts` (phone glue), `hooks.ts`, `PhotoGate.tsx`, `PhotoView.tsx`), `features/lifestyle/cards.tsx` (Body card), `ui/TimeChart.tsx`, `theme/bodyArt.tsx`.
- shared: `body.ts`, `body/trend.ts`, `body/navy.ts`, `commands/body.ts`, `commands/profile.ts` (weigh-ins), `PHOTOS` in `lifestyle-constants.ts`.

## Decisions
- ADR 0056 (screens, photo encryption and queue, departures); 0052 (units), 0054 (Health Connect).

## Gotchas
- Photos are never plain on disk or on the wire: only `keepPhoto` writes them, sealed; `openPhotoUri` opens them in memory.
- A phone without the key sees photos as locked until the 24-word phrase is entered; the phrase must match a photo's `key_id`.
- `record_body_photo` runs only after the upload; the queue's state is a phone-only draft (`photo-upload`).
