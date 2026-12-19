# 0050 — Privacy: one rule in TypeScript, a generated truth table in SQL

**Date:** 2026-12-19 · **Status:** accepted (branch claude/relational-schema; built in stages) · **Amends:** 0029 (who may see what is unchanged)

## Context
The audience rule existed twice, in SQL and in TypeScript, with no parity test.

## Decision
- `audienceAllows(audience, tier, account, minor)` in `packages/shared/src/social.ts` is the only written rule; `effectiveAudience` and `allows` are thin wrappers over it.
- `npm run db:lookups` evaluates it for all 3 × 4 × 2 × 2 = 48 combinations into `app.audience_rules` (seed) and `AUDIENCE_RULES` (`packages/shared/src/db/audience-rules.gen.ts`, for the phone's previews).
- SQL `app.can_view(viewer, owner, kind, item_audience)` computes only the facts SQL has (tier from friendships, blocks and the two preview stand-in ids; the owner's audience for the kind, a workout's own audience overriding it; visibility; minor) and looks the answer up. It holds no audience logic.
- Privacy kinds `diet` and `sleep` (only me or friends, default only me) are rows of `app.privacy_kinds`.
- An exhaustive parity test compares `app.can_view` with `audienceAllows` for every combination, and `audience_rules` with the TS evaluation row for row.

## Consequences
`social_limit()`, `social_default_settings()` and their parity tests go: limits written as CHECKs reach TypeScript through `schema.gen.ts`.
