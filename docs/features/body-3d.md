# 3D body (muscle map)

**Status:** live on Home, in Progress and in every muscles box (ADR 0067, 0122)
**Owner area:** mobile + shared

## What
A 3D human body to turn and tap; muscles take the accent colour by how much of the work they took, or in Progress a colour from red to green by whether their lifts go down or up.

## Where
- Mobile: `apps/mobile/src/features/muscles/`
  - `MuscleBody.tsx` (the view: gestures, loading, one live at a time), `MuscleReadout.tsx` (what is chosen, the layers under the finger, the colour key), `MuscleRadar.tsx`, `MusclesTrained.tsx` (Home's section).
  - No React in: `bodyFile.ts` (the file's layout), `camera.ts`, `renderer.ts` (WebGL 2), `pick.ts` (what a tap goes through), `selection.ts` (what it chooses), `looks.ts` (colours), `scene.ts` (easing, frames), `stage.ts` (one live body), `firstStart.ts` (the crash mark), `load.ts`.
- Used by: Home under the calendar, `MuscleSummary`'s Body page, and Progress (`features/progress/MuscleTrends.tsx`, `scale="trend"`; the readings are `packages/shared/src/muscles/strength.ts`, ADR 0122).
- The file: `apps/mobile/assets/body/body.bin`, made by `npm run body:build` (`scripts/body/build.mjs`) from `muscles-pick.bin` and `muscles-added.bin` (hip flexors and neck, ADR 0120, `scripts/z-anatomy/add-muscles.py`); `npm run body:check` (in `npm test`) fails when it is out of date.
- Pictures of the body: `apps/mobile/assets/sites/` (measurement sites) and `src/theme/poses.gen.ts` (photo pose outlines), made from `body.bin` by `python3 scripts/body/site-pictures.py`; run it again when `body.bin` changes (ADR 0091).
- Sources beside it, not in the app: `muscles.glb`, `muscles-pick.bin`, `muscles-front/back.svg`, `manifest.json` (slug → Z-Anatomy mesh names), `ATTRIBUTION.txt`. Exported by `scripts/z-anatomy/` (Blender) from Z-Anatomy `Startup.blend` (307 MB, `D:\Bored\gym\Z-Anatomy\`, not in git).
- Taxonomy (muscle tree, slugs, radar regions): `packages/shared/src/muscles/`.
- Phone check: `.github/workflows/device.yml`, `scripts/device/`.

## Rules
- Colours come from the theme; one live 3D view in the app; it draws only when something changes.
- Anything heavy that can be off screen uses `ui/inView.tsx`.

## Gotchas
- **Licence:** Z-Anatomy is CC BY-SA 4.0. Keep `ATTRIBUTION.txt` and the credit in Profile > Attributions (`BODY_ATTRIBUTIONS`); our version carries the same licence.
- Mirrored halves can export inside-out; fix with `scripts/z-anatomy/fix-glb-winding.py`.
- Export with Windows Blender 3.6 (see script headers).
- The obliques' front sheets are cut away over the abs by the build, or trained abs would never show.
- A new muscle needs the export (`add-muscles.py`), `npm run body:build`, `site-pictures.py`, a place on the radar (`RADAR_AXES`), exercises that use it, its words in `data/search/exercises/` and the reader trained again, `npm run db:lookups`, and a higher `SYNC_PROTOCOL`: an app from before can neither draw nor name it (ADR 0120).
