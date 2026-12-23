/**
 * Making or restoring the user's photo key on a phone (lifestyle O-6 (b)): one key per account, ever,
 * and no photo sealed with a key the server hasn't named. The phone pulls first, so a key another
 * phone named is known; "I've saved it" waits for that pull and is refused offline. `set_photo_key`
 * runs through the engine like every write, and the phone keeps the key only after a sync (its push
 * answered, the pull to the head) shows the account naming exactly that key: a sync that fails keeps
 * nothing (Try again syncs again), and one that brings another phone's key sends this one to restore.
 * A restored key is kept on the same condition. RN-free.
 */
import { CommandError } from '@swole/shared';
import { keyIdOf } from './crypto';

export interface KeySetupEngine {
  sync(): Promise<void>;
  status(): { lastError: string | null; timedOut: boolean; upgradeRequired: boolean };
  run(name: string, input: unknown): Promise<{ changeId: string | null }>;
  read(table: string): Record<string, unknown>[];
  rejected(): readonly { changeId: string; command: string; input: unknown }[];
  discard(changeId: string): void;
  undo(changeId: string): Promise<unknown>;
}

/** Where making a key stands: `ready` (pulled, the account names none or this screen's own), `taken` (it names another), `offline`. */
export type KeySetup = { kind: 'checking' } | { kind: 'ready' } | { kind: 'taken' } | { kind: 'offline'; reason: string };

const accountKey = (e: KeySetupEngine): string | null => {
  const row = e.read('photo_keys')[0];
  return row ? String(row.key_id) : null;
};

/** Drops a refused naming of `keyId` from "Couldn't sync": the screen says another key is named. */
function discardRefusedNaming(engine: KeySetupEngine, keyId: string): void {
  for (const r of engine.rejected()) if (r.command === 'set_photo_key' && (r.input as { keyId: string }).keyId === keyId) engine.discard(r.changeId);
}

/** Syncs; null when it failed (why, in the phone's words). */
async function synced(engine: KeySetupEngine): Promise<string | null> {
  await engine.sync();
  const s = engine.status();
  if (s.upgradeRequired) return 'Update Swole to set up your photo key.';
  if (s.timedOut) return "Swole's server didn't answer in time. Try again in a minute: your account has to record your photo key first.";
  if (s.lastError) return 'Connect to the internet to set up your photo key: your account has to record it first.';
  return null;
}

/**
 * Pulls to the head, then answers whether the key this screen made (`ownKeyId`) may be named and kept
 * now: `ready` when the account names no key, or names this one (an "I've saved it" that went out
 * offline named it; saving it again keeps it), `taken` when it names another (a refused offline naming
 * of this key then leaves "Couldn't sync", since the screen says so).
 */
export async function checkKeySetup(engine: KeySetupEngine, ownKeyId: string): Promise<Exclude<KeySetup, { kind: 'checking' }>> {
  const offline = await synced(engine);
  if (offline) return { kind: 'offline', reason: offline };
  const named = accountKey(engine);
  if (named === null || named === ownKeyId) return { kind: 'ready' };
  discardRefusedNaming(engine, ownKeyId);
  return { kind: 'taken' };
}

/**
 * Names `key` for the account and keeps it (`keep`) once a sync shows the account naming it.
 * `taken`: another phone named a key first (nothing kept; the refused naming leaves "Couldn't sync",
 * since this screen says so). `offline`: the sync failed; nothing kept, and Try again (checkKeySetup,
 * which counts this key as the screen's own) brings "I've saved it" back to finish it. `naming` is the
 * change this call queued (null when the phone already showed the key named), for discardUnkeptNaming.
 */
export async function nameNewPhotoKey(
  engine: KeySetupEngine,
  key: Uint8Array,
  keep: (key: Uint8Array) => Promise<unknown>,
): Promise<{ kind: 'taken' } | { kind: 'offline'; reason: string; naming: string | null } | { kind: 'kept' }> {
  const keyId = keyIdOf(key);
  let naming: string | null = null;
  if (accountKey(engine) !== keyId) {
    try {
      naming = (await engine.run('set_photo_key', { keyId })).changeId;
    } catch (e) {
      if (e instanceof CommandError && e.code === 'conflict') return { kind: 'taken' };
      throw e;
    }
  }
  const offline = await synced(engine);
  if (offline) return { kind: 'offline', reason: offline, naming };
  if (accountKey(engine) !== keyId) {
    discardRefusedNaming(engine, keyId);
    return { kind: 'taken' };
  }
  await keep(key);
  return { kind: 'kept' };
}

/**
 * Takes back a naming the Create screen queued for a key the phone never kept (the user left after an
 * offline "I've saved it"): undone (if the server then refuses the naming, neither is listed: the
 * engine drops a refusal of what was already undone), or, once the server refused it, dropped from
 * "Couldn't sync". Only leaving the screen does this: if the app is killed there, the naming stays queued.
 */
export async function discardUnkeptNaming(engine: KeySetupEngine, changeId: string): Promise<void> {
  if (engine.rejected().some((r) => r.changeId === changeId)) return engine.discard(changeId);
  await engine.undo(changeId);
}

/**
 * Keeps a key typed back from its phrase once a sync shows the account naming it (a key named here a
 * moment ago and not yet answered is never kept: a photo sealed with it could still be refused).
 */
export async function restorePhotoKey(engine: KeySetupEngine, key: Uint8Array, keep: (key: Uint8Array) => Promise<unknown>): Promise<{ kind: 'kept' } | { kind: 'offline'; reason: string } | { kind: 'other' }> {
  const offline = await synced(engine);
  if (offline) return { kind: 'offline', reason: offline };
  if (accountKey(engine) !== keyIdOf(key)) return { kind: 'other' };
  await keep(key);
  return { kind: 'kept' };
}

/**
 * Whether the Create screen says the account already has a key: when the account names a key other
 * than the one this screen made, or naming it was refused. The screen's own key landing (after keep
 * named it, before the screen closes) is not "already has a key".
 */
export const otherKeyNamed = (account: string | null, ownKeyId: string, setup: KeySetup): boolean => setup.kind === 'taken' || (account !== null && account !== ownKeyId);
