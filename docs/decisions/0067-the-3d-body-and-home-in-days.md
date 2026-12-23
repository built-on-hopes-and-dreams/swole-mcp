# 0067 — The 3D body, and Home over 7, 14 or 30 days

**Date:** 2026-12-23 · **Status:** accepted · **Builds on:** 0002, 0003, 0031, 0034, 0041, 0045, 0066 · **Supersedes:** 0041 on what follows Home's calendar, 0045 on the muscles box's empty second page

## Context
The user asked for two things in the build that fixes build 9: the dashboard's numbers as one card with
partitions and icons (workouts, volume, duration, distance), over the last 7, 14 or 30 days, each with a
green plus or red minus against the window before it; and the 3D muscle body, "never crashes the app, lags, or
bloats", tapped as in swole-gpt ("multiple click selects nested muscles and pass through muscles") but on
our own code, in the muscles box and under Home's calendar with a radar below it, showing the chosen days.

## Decision: Home's numbers
- `features/workout/TrainingCard` replaces the "Last 7 days" strip: three choices side by side (no
  dropdown) over a two by two grid parted by hairlines. A new glyph slot, `distance`.
- `window.ts` works it out: a window is that many times 24 hours up to now, set against the same length before it.
  Workouts are read by date, not by count, so 30 days and the 30 before are whole. Each workout uses its own body weight.
- **The trend is the difference in the stat's own unit** ("+2", "−1,240 kg", "+1 h 10 min"), not a percentage: after a
  week off a percentage has nothing to divide by. Plus is `done` (green), minus `danger` (red). When training began inside
  the window there is nothing to compare with, and the card says so; when it began inside the days before, the card says that too.
- The choice stays on the phone and drives the body and the radar too.

## Decision: the renderer
**expo-gl, with a renderer of our own on it** (`features/muscles/renderer.ts`, about 100 lines of WebGL 2).
- expo-gl is Expo's, released with SDK 58, and is one small native library.
- react-native-filament (swole-gpt's) had its last release in May 2026, before React Native 0.88, needs a second worklets library
  beside Reanimated's, and brings a whole engine. react-native-webgpu brings a second graphics stack. three.js would add
  over a megabyte of JavaScript for one mesh.
- The renderer knows no React and no phone, so the same code draws in a browser: that is how it was looked at.

## Decision: what keeps it from crashing, lagging or bloating the app
- **A body that isn't drawing is really still.** Its placeholder pulses only while a body is on its way. Behind an open sheet it
  used to pulse on, and redrew the screen for as long as the sheet was open.
- **The release build keeps what the 3D view is reached by.** Android's shrinker removes code it sees no caller for, and Expo
  reaches a view through its constructor and expo-gl's C++ reaches `GLContext.flush` by name. Neither package says so for
  GLView, so `app.json` does (expo-build-properties, `extraProguardRules`). Without it the first body ended the whole app, in
  release builds alone: `device.yml` builds and uses the release app for this kind of fault.
- **Size.** `scripts/body/build.mjs` makes one file, `assets/body/body.bin`, 1.4 MB: 78,000 of the export's 200,000
  triangles, normals from the full mesh, and shading worked out once. It is both what is drawn and what a tap is tested
  against, in the layout the graphics chip reads, so opening it parses nothing. The 3.2 MB GLB and 1.8 MB pick mesh stay in the repo
  as its sources and are not in the app.
- **Speed.** The whole body is one draw call (three while something is seen through). Colours are a table of 96, so a new
  choice sends a few numbers. It draws only while something moves; a body at rest costs nothing.
- **One live body in the app** (`stage.ts`): the latest one on screen. It gives up its graphics memory when it scrolls away, its
  screen is covered, or the app goes to the background, and comes back as it was left. Until it draws, a placeholder of the same size stands in.
- **Contained.** A file that won't read, a refused shader, a failed frame or no picture in 12 s ends the body in its own box, with
  Try again; the numbers beside it stay. What code can't catch is a graphics driver that ends the app: `firstStart.ts` leaves a
  mark before the first start of a launch, so after such an end the body waits for a tap and can't do it twice in a row. Closing the app by hand in that first moment leaves the mark as well: one tap starts it. This is
  not a fallback (0031): nothing else is drawn in its place.

## Decision: touch
- Sideways turns it (claimed at 8 px, sooner than the box at 12 and an exercise's pages at 24); up and down scrolls the page. A button turns it round.
- **Taps** (`selection.ts`): the group; then the muscle under the finger; then, in the same place, each muscle behind it and round to the
  first again. Another group starts there; beside the body clears. The view comes in on what was tapped, so the next tap has room.
- **The layers are listed** under the body, from the skin in, as chips: a muscle no finger can reach is one tap away. What is chosen shows its share of the work.
- Tapping works wherever the body is: Home, and the box's Body page (running and finished workouts, recap, templates, an exercise, a friend's post).

## Decision: colour
Grey: no work. Towards the accent: worked, stronger the more of the work it took (the bars' and the calendar's rule). Chosen: lit
towards white with a bright edge, everything else seen through. All from the theme.

## Decision: the radar
Nine regions (`packages/shared` `muscles/radar.ts`), each of the 18 groups in exactly one, with its share in words. The outer ring is the
region that took the most. The region of the muscle chosen on the body lights up.

## One change to the model
The front sheets of the obliques are tendon and cover the abs entirely: trained abs would never show, and a tap on them would choose the
obliques. The build cuts the sheets away over the abs.

## Consequences
- A native module, so a new app build. `metro.config.js` exists now, only to bundle `.bin` files.
- `.github/workflows/device.yml` builds the real app and uses it on an emulator against a local stack, with pictures, whenever native code or the
  body changes: the first check here that the native code compiles and draws before a deploy.
- The model is CC BY-SA 4.0: the credit is in Profile > Attributions, and our reduced version carries the same licence.
