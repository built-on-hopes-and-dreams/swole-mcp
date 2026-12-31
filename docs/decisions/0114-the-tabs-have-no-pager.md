# 0114 — The tabs have no pager, and each button carries its own light

**Date:** 2026-12-31 · **Status:** accepted · **Replaces:** the navigator of 0043; in 0106, the gliding capsule

## Context
The user, on the live app: "horrendous. from now on make sure all screens are responsive based on the various zoom settings of the device itself", "when i click different tabs, there is a glitch in the button which is selected", and "what is this MASSIVE GAP AT THE END OF EVERY SCREEN".

A film of the phone, frame by frame, showed the glitch: after a tap on Progress, Progress was lit, then Dashboard again, then Progress; the capsule and the names showed different tabs meanwhile. The top tabs sit on a pager that reports each page it has slid to, and the navigator takes that report for a choice. When a page is heavy the report of the tap before arrives after the next one, and puts its tab back. Swiping, the pager's only use, has been off since 0064.

The names were set at 12 in bold, so "Dashboard" filled 57 of its button's 65 dp on a phone 360 dp wide, on a light as wide as the button. The check only asked whether words were cut.

## Decision
- **Expo Router's own bottom tabs** (`expo-router/js-tabs`) hold the five sections. Nothing but a tap, Back or a link changes the open tab.
- **The bar stays drawn by us.** The library's own can't blur the page on Android from inside the navigator, float, or hide with the page. What it does well is copied: the open tab's look belongs to its button.
- **The light is a lying capsule behind the icon, inside the open tab's button,** drawn in the frame that lights the name. It opens in its place and never travels.
- **Names are sized from the button's width, the phone's text size and its bold text,** and keep 6 dp to the next (`nameSize`).
- **Nothing of the page shows behind the phone's own buttons** (`footFade`).
- **A page's end keeps no room for the pill,** which is away there (`hide.ts`). Where the pill stays (a page that hardly scrolls, a screen reader, less motion) the page ends clear of it (`TabScrollView`).
- **A button in an input stands in the middle of the box's end** whatever its size (`boxButtonPlace`).

## Consequences
- `react-native-pager-view` and `react-native-tab-view` have no user left. They stay in `package.json` until the next app build, since taking native code out changes what an update can be sent to.
