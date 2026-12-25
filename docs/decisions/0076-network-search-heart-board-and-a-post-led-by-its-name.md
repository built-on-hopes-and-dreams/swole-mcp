# 0076 — Network: search, a heart, this week's board, and posts led by their name

**Date:** 2026-12-25 · **Status:** accepted · Changes 0029 and 0045 (what a feed post shows) · Builds on 0074

## Context
The user wanted the strip of six buttons on Network gone and a clear feed: a search bar on top as on Instagram, a heart with a badge beside it, the QR code beside that, a leaderboard card first, no privacy button. In the feed: no slash, no
rail, no exercise pictures, and the post's title as what the eye meets; "the thing in focus appears bigger", on the friends screens only.

## Decision
- **One row on top:** `SearchButton` (opens `/social/search`, which shows your friends until you type), the heart (`/social/activity`) and the QR code. Privacy is in Profile; the board is the card under the row.
- **One page behind the heart** (`social/activity.tsx`) replaces the requests and notifications pages: requests first, with Accept and Decline, then what friends did (New, Earlier), then requests you sent. There is one route kind, `activity`,
  for pushes too; an older path opens Home, as any unknown one does.
- **One count** (`waitingCount`) on the heart and the tab: requests until they are *answered*, and everything else until it is *read*. Opening the page never clears a request.
- **The board card** (`WeekCard`, `Standing`, `ui/Podium`): the first three on steps, you under them when you are further down. People alike in every figure share a place (`placesOf`, on the board's page too). With no workouts yet it shows
  who is in, not three winners with nothing.
- **A cover is told its parts** (`CoverParts`): `COVER_IN_FEED` has the name as the largest words, the figures in one small row and no pictures; `COVER_OPENED` is the scoreboard with the rail and pictures. The share preview draws what the feed draws.
- **A post names two exercises** and how many more (`FirstExercises`), on two lines at most; a long name gives way, never the count. The opened post has them all.
- **The slash is gone** (it was in 0034, 0036 and 0040; the user asked for it to go everywhere). `ScorePanel` is a card with four round corners, on the recap and in the running workout, or a quieter block `inside` the opened post. The recap lost its heaviest set and hardest-worked muscle, and its template offer moved last, both asked for.
- **Emphasis is a prop** (`UserRow` `focus`, `StatStrip` `size`), so the rule stays on the friends screens. It is not a rule for the rest of the app.

## Consequences
- The feed asks for no exercise pictures. The API's feed never carried them (the phone knows each exercise's picture), so nothing changes there.
- The server and the app must go out together: a push now carries `notification/activity`. No database change.
- The phone also asks for requests every two minutes while it is open, as it does for notifications.
