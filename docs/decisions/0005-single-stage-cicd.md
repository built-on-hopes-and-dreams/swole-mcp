# 0005 — Single-stage CI/CD

**Date:** 2026-12-12 · **Status:** accepted

## Decision
One deploy stage ("preview"), from `main`. Based on swole-gpt's pipeline (GHCR image + deploy hook, EAS fingerprint → build or OTA), with changes:
- PR checks (`ci.yml`) reused as the deploy gate.
- Supabase migrations, edge functions and reference-data seeding are part of the deploy, and run before api/mobile.
- One workflow; Turborepo's affected graph decides api/mobile deploys (per-package lockfile diff), path filter for supabase/data. Deploys queue instead of cancelling.
- Native fingerprint excludes per-run values, so JS-only changes ship as OTA updates.
- API: Render builds `apps/api/Dockerfile` (single esbuild bundle, no `node_modules`) on a deploy hook. No container registry.
- Deploy logic lives in `scripts/deploy/*.mjs`, so a laptop can deploy exactly like CI when Actions is unavailable.
- EAS manages build numbers and app env vars (no `eas.json` rewriting in CI).
- Unconfigured services skip with a warning instead of failing.

Details: `docs/ci-cd.md`.
