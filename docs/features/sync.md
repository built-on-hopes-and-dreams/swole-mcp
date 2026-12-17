# Sync and live updates

**Status:** in progress (branch claude/instant-sync)
**Owner area:** mobile, api, shared, db

## What
The user's data stays on the phone and syncs through an outbox (ADR 0008). A change made elsewhere (an agent over MCP, another phone) reaches the open app at once; open editors reload or ask, and the changed parts glow with "Claude edited" (ADR 0030).

## Where
- mobile: `apps/mobile/src/data/sync.ts` (push, pull, `refresh`), `data/pull.ts` (apply, `ownRowVersion`), `data/live.ts` + `data/liveSupabase.ts` (live channel), `data/liveDraft.ts` + `data/useLiveDraft.ts` (live editors), `ui/ChangedElsewhere.tsx`, `data/agentEdits.ts` + `data/useAgentEdits.ts` + `ui/AgentEdit.tsx` + `features/live/AgentRow.tsx` + `features/live/AgentAdding.tsx` (agent effects), `features/live/serverViews.ts`, `features/social/ownPostWorkout.ts`, `user/UserScope.tsx` (wiring)
- api: `apps/api/src/library/routes.ts` (`/sync/push`, `/sync/pull`, cursor v2), `library/store.ts`, `commands/runner.ts` (`editing` signal)
- shared: `packages/shared/src/sync.ts`, `packages/shared/src/live.ts` (`liveTopic`, `LIVE_EVENTS`)
- db: `supabase/migrations/20261217083700_instant_sync.sql`

## Decisions
- Per-user change numbers in commit order; no pull hold-back.
- One private Broadcast per transaction per user; the signal is a hint, the pull is the truth.
- Live channel open only in front; catch-up on foreground and every join.
- Editors plug in with `useLiveDraft(db, { entity, id, base, dirty, reload })` and render `ChangedElsewhere`.
- Live editors: template, routine, own exercise, exercise settings (drawer). Views that re-render on a pull: template and routine pages, exercise drawer, workout page and recap, the library lists, start-workout templates, home routines and history.
- Agent effects: wrap a screen in `AgentEditScope` (from `useAgentEditView`), mark parts with `LiveMark path="…"` (doc keys joined by `/`, list items by id), rows with `AgentRow`, one field of another document with `AgentField` (thin line, no label). None on a first pull. Lists take `AgentAdding entity=… thing="a …"` for a new document being made. Screens read from the server follow through `features/live/serverViews.ts`. A control on a finished workout waits while an agent edits it (`waitLine`).
- Strict: an unreadable pulled row fails the pull (ADR 0031); nothing is skipped.
- No compatibility layer: the database and the API deploy together; old timestamp cursors get 400.

## Gotchas
- Private channels need "Allow public access" off in Realtime settings, or anyone could join a topic.
- Don't `ALTER TABLE realtime.messages`; only add policies.
- An editor's base version is the row's `updated_at` (`ownRowVersion`), not the document's `updatedAt`: they differ after deletes and server stamps.
- A new editor saves under the same id after "Keep mine" on a deleted record, so the save brings it back.
