# 0105 — What friends do is told at once, and what a push came to is read

**Date:** 2026-12-31 · **Status:** accepted · **Changes:** 0029's refresh, 0030's reserved `social` event

## Context
The user, with two accounts: "sent a friend request, saw nothing on the recieving account. no notification nothing". The request was stored. The app that should have shown it asked the server every two minutes, and after coming to the front only when its last answer was over 30 seconds old. The live channel (ADR 0030) had a `social` event, reserved and never sent. The phone's notification has more links: permission, which someone who only receives requests was never asked for; the token; Expo; and Google, which needs the Firebase key a person puts at Expo. Expo says whether Google took a message only in a receipt, and nobody read those.

A second fault on the way: "Add friend" turned to "Requested" as it was pressed. With the server out of reach the change back needed that same server.

## Decision
- **The database tells it.** Triggers on friend requests, friendships and notifications send `social` to the people a row is about, whatever function wrote it. The payload is empty. A decline signals only who declined, so it stays silent.
- **The app reads again** what lies between people on that event, and what waits for an answer each time it comes to the front or the channel joins (`features/live/serverViews.ts`). The two-minute question stays as the net under a lost hint.
- **A request reads as sent once the server has it.** Until then the button says "Sending…". The other taps still show at once, and go back by what was there before when they fail, with no server needed.
- **Notifications are asked for on the first look at Network** too, once per person, as at the first workout.
- **Receipts are read.** What Expo takes gets a job that asks, from 30 seconds on, what Google said, and logs it by name: "reached the phone's own service", or the refusal. A phone that is gone loses its token.
- **The deploy says whether Expo holds the Firebase key**, and never stops for it.

## Consequences
- `scripts/device/requests.mjs` has two people: the count with the app on another page, a second request on the open page, one taken back while the app was away, one sent with the server out of reach, and then whether the notification came. That last part depends on Expo and Google, so it is said and fails nothing.
- One phone holds one person: signed out, an account gets no notifications there.
