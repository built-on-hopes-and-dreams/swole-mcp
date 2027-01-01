# 0117 — The server says who may bring a SwoleGPT account over

**Date:** 2026-12-31 · **Status:** accepted, closed for everybody · **Changes:** 0100 (its "closed by one switch")

## Context
`SWOLEGPT_OPEN` was a constant in the app and the API: opening the import took a release, and opened it for all at once. It has to open for one account first, then more, then everyone, and close again, with no new app version.

## Decision
- **One setting of the server, `SWOLEGPT_ALLOWED`:** account ids with commas between, `*` for everyone, empty for nobody. It is read when the server starts, as `ADMIN_USER_IDS` is, and changed by the `swolegpt import` workflow, which looks the ids up by username and restarts the same code: no step by hand in Render or Supabase.
- **Not a table.** A table needs a migration, grants and a policy that keep every person and agent out, and a way to edit it, for a list a handful of ids long that ends as `*`. A wrong row would be found by whoever it shuts out; a wrong setting is found before the server answers anyone. What a table would give, a change without a restart, isn't needed.
- **What can't be read stops the server** (`requireEnv`): an entry that is no account id, `*` among ids, an empty entry, a list without `SWOLEGPT_URL`, an address that isn't https. The message names the entry by its place and never repeats it.
- **Account ids, not email addresses:** an address can change hands and is personal. No id is in the repository either. `render.yaml` doesn't name the setting, so a deploy leaves it as it is; a test holds that.
- **One gate before every door** (`routes.ts`). A door is shut unless it says otherwise, and whoever isn't let in hears the same 403 `swolegpt_closed` as while it was closed. The page the browser comes back to, and the document that names Swole to SwoleGPT, have no person to ask about: they answer while anyone is let in.
- **The app asks** `GET /v1/swolegpt/access`: `none`, `undo` or `open`, about the person who asks and nobody else. The answer is kept with what the app has read, so without a connection it is the last one. No answer yet, an error or `none`: no tile and no message.
- **Taken off the list, they keep the undo.** While something they brought over is there, `undo` shows the page with what came over and the button that takes it back; both go with the last undo. A sign-in or a look that was under way can't go on. A save that had begun finishes, and can be undone.

## Consequences
- A change takes a restart, about a minute, and the app sees it when Profile is next opened.
- Closing means emptying `SWOLEGPT_ALLOWED` and leaving `SWOLEGPT_URL`: without the address every door is shut, the undo's too.
- An export someone was looking at when they were taken off stays on the server, as any that is left open, until they are let in and start again or give it up, or their account is deleted.
- No link opens the import's page but SwoleGPT's own sign-in coming back to an app that was closed meanwhile.
