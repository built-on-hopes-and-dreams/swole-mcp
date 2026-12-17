import { randomUUID } from 'node:crypto';
import {
  CommandError,
  SCOPE_OF_ENTITY,
  SYNC_ENTITIES,
  sameJson,
  syncIdOf,
  type AgentScope,
  type CommandContext,
  type CommandDef,
  type CommandErrorBody,
  type DocOf,
  type Loaded,
  type Notice,
  type SyncEntity,
} from '@swole/shared';
import type { CommandStore, CommitPayload } from './store.js';

/** Who is calling. A first-party caller is the user's own app; it has every permission. */
export interface Principal {
  userId: string;
  clientId: string | null;
  clientName: string;
  scopes: readonly AgentScope[];
  firstParty: boolean;
}

export type RunResult = { ok: true; output: unknown; replayed: boolean } | { ok: false; status: number; body: CommandErrorBody };

export const STATUS_OF_ERROR: Record<CommandErrorBody['error'], number> = {
  invalid: 400,
  not_found: 404,
  forbidden: 403,
  stale: 409,
  conflict: 409,
  in_progress: 409,
  integrity: 500,
  internal: 500,
};

const fail = (e: CommandError): RunResult => ({
  ok: false,
  status: STATUS_OF_ERROR[e.code],
  body: { error: e.code, message: e.message, detail: { ...e.detail } },
});

/** JSON values compared as Postgres compares jsonb: key order doesn't matter. */
export { sameJson };

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

interface Staged {
  entity: SyncEntity;
  id: string;
  op: 'put' | 'delete';
  expect: string | null;
  doc?: unknown;
}

interface Attempt {
  output: unknown;
  staged: Staged[];
  notices: Notice[];
  undo: string | null;
  uuids: string[];
}

/**
 * Runs one command for one caller (docs/decisions/0026-mcp-first-commands.md):
 * parse the input, check the permission, run the handler against the user's data, check every
 * document it staged, and commit them in one transaction with the audit row.
 *
 * Versions are `updatedAt` stamps, so the stamp of a write must be later than every version it
 * replaces (phones keep the newest stamp). When the clock isn't, the handler is run again a
 * millisecond after the newest one, with the same new ids, so the answer is the same.
 */
export async function runCommand(
  store: CommandStore,
  def: CommandDef,
  principal: Principal,
  raw: unknown,
  o: { clock?: () => number; report?: (e: unknown) => void } = {},
): Promise<RunResult> {
  const clock = o.clock ?? Date.now;
  try {
    if (!principal.firstParty && !def.scopes.some((s) => principal.scopes.includes(s)))
      throw new CommandError('forbidden', `This agent wasn't given permission for ${def.name}. The user can grant it in the app under Profile, Connected agents.`, {
        needs: [...def.scopes],
      });

    const parsed = def.input.safeParse(raw ?? {});
    if (!parsed.success) {
      const first = parsed.error.issues[0]!;
      throw new CommandError('invalid', `${first.path.length ? `${first.path.join('.')}: ` : ''}${first.message}`, {
        path: first.path.map((p) => (typeof p === 'symbol' ? String(p) : p)),
        issues: parsed.error.issues.map((i) => ({ path: i.path.map(String), message: i.message })),
      });
    }
    const input = json(parsed.data) as Record<string, unknown>;
    const key = typeof input.idempotencyKey === 'string' ? input.idempotencyKey : null;

    // A retry of a call that already committed: same answer, nothing written again.
    if (key) {
      const prior = await store.changeByKey(principal.userId, principal.clientId, key);
      if (prior) {
        if (prior.command !== def.name || !sameJson(prior.input, input))
          throw new CommandError('conflict', 'This idempotency key was already used for a different call. Use a new key for a new call.', { changeId: prior.id });
        return { ok: true, output: prior.output, replayed: true };
      }
    }

    // Every write must be stamped after the newest version it replaces, or the phone's
    // last-write-wins would ignore it. When the server clock is behind, run again stamped just
    // after it, until the stamp is ahead of everything the run read (a document can change
    // between runs). The commit's version check then refuses any change after this read.
    let now = clock();
    let attempt = await attempt1(store, def, principal, input, new Date(now).toISOString(), null);
    for (let tries = 0; ; tries++) {
      const newest = Math.max(0, ...attempt.staged.map((s) => (s.expect ? Date.parse(s.expect) : 0)));
      if (newest < now) break;
      if (tries === 3) throw new CommandError('stale', 'These documents keep changing while this call runs. Read them again and retry.');
      now = newest + 1;
      attempt = await attempt1(store, def, principal, input, new Date(now).toISOString(), attempt.uuids);
    }
    const stamp = new Date(now).toISOString();

    await checkStaged(store, def, principal, attempt.staged, stamp);
    const output = finishOutput(def, attempt.output, attempt.notices);

    if (attempt.staged.length === 0 && !attempt.undo) return { ok: true, output, replayed: false };
    announceEditing(store, principal, attempt.staged, o.report);

    const payload: CommitPayload = {
      changeId: randomUUID(),
      user: principal.userId,
      clientId: principal.clientId,
      clientName: principal.clientName,
      command: def.name,
      input,
      output,
      idempotencyKey: key,
      undo: attempt.undo,
      now: stamp,
      changes: attempt.staged,
    };
    const committed = await store.commit(payload);
    if (!committed.replayed) checkStored(attempt.staged, committed.stored ?? [], stamp);
    return { ok: true, output: committed.output, replayed: committed.replayed };
  } catch (e) {
    if (e instanceof CommandError) return fail(e);
    // A bug or an outage: logged in full, and the agent gets a typed answer with no internals.
    o.report?.(e);
    return fail(
      new CommandError(
        'internal',
        "Something went wrong in Swole. A write may or may not have been kept: retry with the same idempotencyKey (it never writes twice), or read the document to see.",
      ),
    );
  }
}

/**
 * Tells the user's open apps that an agent is about to change these documents (ADR 0030): an open
 * editor or viewer shows "<agent> is editing" until the change lands. Sent just before the commit,
 * the first moment the documents are known. Not awaited and never thrown: a hint can't slow or
 * fail a write. `by` is the name the commit stores with each version (command_commit), so the
 * app matches the two. `base` is each document's version before the change: a late hint for a
 * change the app already has is ignored there. The app's own calls send nothing.
 */
function announceEditing(store: CommandStore, principal: Principal, staged: readonly Staged[], report?: (e: unknown) => void): void {
  // An undo whose items are all gone already changes nothing: there is nothing to announce.
  if (principal.firstParty || !principal.clientId || staged.length === 0) return;
  const payload = { by: principal.clientName, docs: staged.map((s) => ({ entity: s.entity, id: s.id, base: s.expect })) };
  try {
    store.signal(principal.userId, 'editing', payload).catch((e: unknown) => report?.(e));
  } catch (e) {
    report?.(e);
  }
}

/**
 * The database's own copy of every record written, as it answered after the commit: the answer
 * was built from the staged documents, so they must be what is stored. command_commit compares
 * them inside the transaction first (a difference there rolls back, nothing kept); this second
 * check guards the answer itself, after the commit, so a difference here says the change was kept.
 */
function checkStored(staged: Staged[], stored: NonNullable<Awaited<ReturnType<CommandStore['commit']>>['stored']>, stamp: string): void {
  for (const s of staged) {
    const row = stored.find((r) => r.entity === s.entity && r.id === s.id);
    const same = row && row.version === stamp && (s.op === 'put' ? !row.deleted && sameJson(row.doc, s.doc) : row.deleted);
    if (!same)
      throw new CommandError(
        'integrity',
        'The change was saved, but what Swole read back differs from what was sent. Read the document again before relying on it, and tell the user.',
        { entity: s.entity, id: s.id, kept: true },
      );
  }
}

async function attempt1(store: CommandStore, def: CommandDef, principal: Principal, input: unknown, now: string, replayUuids: string[] | null): Promise<Attempt> {
  const user = principal.userId;
  const staged: Staged[] = [];
  const notices: Notice[] = [];
  const uuids: string[] = [];
  let undo: string | null = null;
  const stage = (s: Staged) => {
    if (staged.some((x) => x.entity === s.entity && x.id === s.id)) throw new Error(`${def.name} staged ${s.entity} ${s.id} twice`);
    staged.push(s);
  };
  const ctx: CommandContext = {
    now,
    uuid() {
      const id = replayUuids ? replayUuids[uuids.length] ?? randomUUID() : randomUUID();
      uuids.push(id);
      return id;
    },
    async get<E extends SyncEntity>(entity: E, id: string, o?: { withDeleted?: boolean }) {
      const rows = await store.load(user, [entity], [id], o?.withDeleted ?? false);
      return (rows[0] as Loaded<E> | undefined) ?? null;
    },
    async list<E extends SyncEntity>(entity: E, o?: { withDeleted?: boolean }) {
      return (await store.load(user, [entity], null, o?.withDeleted ?? false)) as Loaded<E>[];
    },
    workouts: (q) => store.workouts(user, q),
    catalog: () => store.catalog(),
    profile: () => store.profile(user),
    changes: (q) => store.changes(user, q),
    change: (id) => store.change(user, id),
    put<E extends SyncEntity>(entity: E, doc: DocOf[E], expect: string | null) {
      const id = syncIdOf(entity, doc as { id?: string; exerciseId?: string });
      if (!id) throw new Error(`${def.name} staged a ${entity} without an id`);
      stage({ entity, id, op: 'put', expect, doc: json(doc) });
    },
    remove(entity, id, expect) {
      stage({ entity, id, op: 'delete', expect });
    },
    undoes(changeId) {
      if (undo) throw new Error(`${def.name} undoes two changes`);
      undo = changeId;
    },
    notice(n) {
      notices.push(n);
    },
  };
  const output = await def.run(input as never, ctx);
  return { output, staged, notices, undo, uuids };
}

/** Every staged write is checked here, whatever the handler meant: a slip becomes an error, not bad data. */
async function checkStaged(store: CommandStore, def: CommandDef, principal: Principal, staged: Staged[], stamp: string): Promise<void> {
  if (def.annotations.readOnlyHint && staged.length) throw new Error(`${def.name} is read-only but staged writes`);
  for (const s of staged) {
    const scope = SCOPE_OF_ENTITY[s.entity];
    if (scope == null && !principal.firstParty)
      throw new CommandError('forbidden', `Agents can't change a ${s.entity}: it speaks for you to other people.`, { entity: s.entity, id: s.id });
    if (scope != null && !principal.firstParty && !principal.scopes.includes(scope))
      throw new CommandError('forbidden', `This changes a ${s.entity.replace('_', ' ')}, which needs ${scope}.`, { needs: [scope], entity: s.entity, id: s.id });
    if (s.op === 'put') {
      const res = SYNC_ENTITIES[s.entity].safeParse(s.doc);
      if (!res.success) throw new Error(`${def.name} staged an invalid ${s.entity}: ${res.error.message}`);
      if (!sameJson(json(res.data), s.doc)) throw new Error(`${def.name} staged a ${s.entity} with fields the schema drops`);
      if (syncIdOf(s.entity, res.data as { id?: string; exerciseId?: string }) !== s.id) throw new Error(`${def.name} staged a ${s.entity} under another id`);
      if ((res.data as { updatedAt?: string }).updatedAt !== stamp) throw new Error(`${def.name} staged a ${s.entity} not stamped with the command's time`);
      if (s.entity === 'workout' && (res.data as DocOf['workout']).endedAt == null)
        throw new CommandError('invalid', 'Agents can only write finished workouts; a workout is started on the phone.', { entity: s.entity, id: s.id, path: ['endedAt'] });
    }
    if (s.entity === 'workout') {
      const [cur] = await store.load(principal.userId, ['workout'], [s.id], true);
      if (cur && !cur.deleted && (cur.doc as DocOf['workout']).endedAt == null)
        throw new CommandError('in_progress', 'That workout is running on the phone. It can be changed once it is finished.', { entity: 'workout', id: s.id });
    }
  }
}

function finishOutput(def: CommandDef, out: unknown, notices: Notice[]): unknown {
  const o = { ...(out as Record<string, unknown>) };
  if (notices.length) {
    if (!Array.isArray(o.notices)) throw new Error(`${def.name} raised notices but its output has no notices field`);
    o.notices = [...(o.notices as Notice[]), ...notices];
  }
  return json(def.output.parse(o));
}
