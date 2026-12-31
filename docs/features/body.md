# Body (weight, measurements, body fat, cycle, photos)

**Status:** in progress (P2-C screens done; Health Connect import and dashboard marks are P2-D)
**Owner area:** mobile, shared

## What
Weigh in in a few taps and see the smoothed trend, the weekly rate with its range (14 or 28 days) and the change over the current phase; log a round of measurements (weight, height and the tracked tape sites, each with its picture); log body fat with its method, see lean and fat mass and save a US Navy estimate; mark period days to shade the weight chart; take progress photos that are sealed on the phone, compare them side by side or with a slider, and share one on purpose.

## Where
- mobile routes `apps/mobile/src/app/(app)/(main)/body/`: `index` (Body), `weigh`, `fat` (drawers), `measure`, `photos`, `camera`, `photo`, `compare`, `photo-key` (recovery phrase); `sites` (which sites and how often). The weigh-in reminder stands on the Body page (ADR 0109).
- One table for all of them (ADR 0073): `BODY_MEASUREMENTS` in shared `body.ts` says what can be measured, `commands/measurements.ts` writes it, `app.body_measurements` holds it.
- mobile features `apps/mobile/src/features/body/` (`BodyParts.tsx`, `CycleMarks.tsx`, `format.ts`, `hooks.ts`, `rounds.ts`), `features/photos/` (`crypto.ts`, `phrase.ts` + `wordlist.ts`, `jpeg.ts`, `store.ts`, `queue.ts`, `deletes.ts`, `lock.ts`, `service.ts` (phone glue), `hooks.ts`, `PhotoGate.tsx`, `PhotoView.tsx`), `features/lifestyle/cards.tsx` (Body card), `ui/TimeChart.tsx`, `theme/bodyArt.tsx`.
- shared: `body.ts`, `body/trend.ts`, `body/navy.ts`, `commands/body.ts`, `commands/measurements.ts`, `PHOTOS` in `lifestyle-constants.ts`.

## Decisions
- ADR 0073 (one table; weight and height need no health-data consent, so Lifestyle offers them under the notice too); 0056 (screens, photo encryption and queue, departures); 0052 (units), 0054 (Health Connect); 0093 (this page alone holds the body's trends; without the consent it shows the weight).

## Gotchas
- Photos are never plain on disk or on the wire: only `keepPhoto` writes them, sealed; `openPhotoUri` opens them in memory.
- One photo key per account (`photo_keys`, `set_photo_key`): a phone without it restores it from the 24-word phrase, which must match the account's key id; a new key is made only after a pull shows the account naming none (never offline), and a made or restored key is kept only once a sync shows the account naming it (`photos/keySetup.ts`), so no photo is sealed with a key the server could refuse. Leaving the screen after an offline "I've saved it" takes that naming back (`discardUnkeptNaming`: undone, or dropped from "Couldn't sync" once refused). An app killed on that screen can't, so its naming stays queued. Photos open only once the mirror shows the account's key. A `record_body_photo` the server refuses after the phone ran it is settled when it comes back through sync (`settleRefusedRecords`): a final refusal removes the object and copy and says so; any other keeps the copy under "Couldn't sync" until Try again records it or Discard drops it.
- Deleting a photo has Undo: it is held in the `photo-delete` draft for the snackbar's time, then deleted (`features/photos/deletes.ts`).
- `record_body_photo` runs only after the upload; the queue's state is a phone-only draft (`photo-upload`).
