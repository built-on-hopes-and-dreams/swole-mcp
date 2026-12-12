# 0005 — Single-stage CI/CD

**Date:** 2026-12-12 · **Status:** accepted

## Decision
One deploy stage ("preview"), from `main`. Based on swole-gpt's pipeline (GHCR image + deploy hook, EAS fingerprint → build or OTA), with changes:
- PR checks (`ci.yml`) reused as the deploy gate.
- Supabase migrations, edge functions and reference-data seeding are part of the deploy, and run before api/mobile.
- One workflow with path filters, not one workflow per app; deploys queue instead of cancelling.
- API ships as a single esbuild bundle: runtime image has no `node_modules`.
- Unconfigured services skip with a warning instead of failing.

Details: `docs/ci-cd.md`.
