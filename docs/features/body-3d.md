# 3D body (muscle map)

**Status:** assets imported, UI not built
**Owner area:** mobile + shared

## What
A rotatable 3D human body; muscles are tappable and colorable (load, recovery, targets). Core UI centrepiece.

## Where
- Model + overlays: `apps/mobile/assets/body/` — `muscles.glb` (3D), `muscles-pick.bin` (tap picking), `muscles-front/back.svg` (2D fallback), `manifest.json` (slug → Z-Anatomy mesh names), `ATTRIBUTION.txt`.
- Taxonomy (muscle tree, slugs, zod schemas): `packages/shared/src/muscles/`.
- Re-export pipeline (Blender, Python): `scripts/z-anatomy/`.
- Source model: Z-Anatomy `Startup.blend` (307 MB) at `D:\Bored\gym\Z-Anatomy\` — not in git.
- Legacy renderer for reference only (old swole-gpt, Expo 57): `docs/legacy/swole-gpt-muscle-map/`.

## Decisions
- Legacy app rendered with `react-native-filament` (3D) and `react-native-svg` / Skia (2D). Re-evaluate before adopting.
- Muscle colors/materials must come from the active theme (ADR 0002); 3D view loads async behind a skeleton (ADR 0003).

## Gotchas
- **License:** Z-Anatomy is CC BY-SA 4.0. Derived assets must keep attribution and stay CC BY-SA — keep `ATTRIBUTION.txt` and show credit in-app.
- Mirrored halves can export inside-out; fix with `scripts/z-anatomy/fix-glb-winding.py`.
- Export with Windows Blender 3.6 (see script headers).
