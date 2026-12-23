/**
 * A change the server refused after the phone showed it as saved. The engine tells of each one once
 * (engine.onRefused), as its rows go back to the server's, and this says so at the top of whatever
 * screen is open; "Couldn't sync" on Today keeps it, with Try again. RN-free.
 */
import { CommandError, commandByName, type CommandErrorBody } from '@swole/shared';
import type { Engine, RejectedChange } from '../../data/engine';
import type { createNotices } from '../../ui/notice/notices';

type Notices = Pick<ReturnType<typeof createNotices>, 'show'>;

/** Refusals whose own service tells the user (features/photos: it also removes the photo's files). */
const TOLD_ELSEWHERE = new Set(['record_body_photo']);

/** Why a save was refused, in the user's words. `internal` is written for agents. */
export function refusalText(e: Pick<CommandErrorBody, 'error' | 'message'>): string {
  if (e.error === 'internal') return 'Something went wrong in Swole.';
  return e.message;
}

/** Why a save that waited for the server failed: its refusal, or what stopped the call. */
export const saveFailure = (e: unknown): string =>
  e instanceof CommandError ? refusalText({ error: e.code, message: e.message }) : e instanceof Error ? e.message : String(e);

/** Posts a notice for every refusal the user hasn't been told; a tap opens the list. Returns stop. */
export function postRefusals(engine: Pick<Engine, 'onRefused'>, notices: Notices, announce: (text: string) => void, open: () => void): () => void {
  return engine.onRefused((all: readonly RejectedChange[]) => {
    const refused = all.filter((r) => !TOLD_ELSEWHERE.has(r.command));
    const first = refused[0];
    if (!first) return;
    const title = refused.length === 1 ? "A change didn't save" : `${refused.length} changes didn't save`;
    const body = `${commandByName(first.command)?.title ?? first.command}: ${refusalText(first.error)} Tap to see it.`;
    notices.show({ key: `refused:${first.changeId}`, title, body, ttlMs: 8000, onPress: open });
    announce(`${title}. ${body}`);
  });
}
