# 0111 — An invite is a web page

**Date:** 2026-12-31 · **Status:** accepted · **Changes:** 0029's invite link

## Context
"Share invite link" sent `swole://u/test`. A chat shows that as plain text: nobody can tap it, and a friend without Swole gets nothing. The user: "what is this share link", "i dont have domain yet".

## Decision
- **A link is `https://<our address>/u/<username>`.** The API serves the page: "@test invited you to Swole", Open in Swole (`swole://u/test`), Get the app, and one line on installing it. Its title is the card a chat shows.
- **It knows nothing.** The username is the one in the link; the page is the same whether that account exists or not, reads no data, and tells anything that is not a username that the link isn't complete (404).
- **One setting says where links live:** `INVITE_SITE` in shared `social.ts`. Null is the API's own address. With a site set, that site serves the page and the old address answers 301 to it, so links already shared go on working. The app reads links on both.
- **Get the app** (`/get`) goes to the file `latest.json` names (`RELEASE_URL`, the address the app itself asks, ADR 0085), so the link never names a build. An iPhone is told Swole is on Android for now, with no button.
- **The QR code keeps `swole://`.** It is read in person, mostly by a phone that has Swole, and has to work with no connection.
- **Every deploy of the API opens an invite as a friend would** (`checkInvites`): the page and its title, the picture, and that Get the app ends at a real file.
- **The API's address, not a static host.** GitHub Pages never sleeps, but can't put the name in the chat's card, since that is read without running scripts, and has to be switched on by the owner. The free API sleeps after 15 quiet minutes, and then the first tap waits about a minute (https://render.com/docs/free).

## Later
- The next app build can claim `https://<our address>/u/*` (Android App Links: an intent filter with `autoVerify`, and `/.well-known/assetlinks.json` on that address), so that a tap goes straight into the app. That is native, so it waits for a build.
