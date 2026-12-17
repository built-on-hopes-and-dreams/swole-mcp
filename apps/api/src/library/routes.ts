import type { FastifyBaseLogger, FastifyPluginAsync, FastifyReply } from 'fastify';
import {
  SYNC_ENTITIES,
  SYNC_PULL_LIMIT,
  syncIdOf,
  syncPushRequestSchema,
  type ApiError,
  type CatalogPullResponse,
  type SyncPullResponse,
  type SyncPushResponse,
} from '@swole/shared';
import type { LibraryStore, PullCursor, PushChange } from './store.js';

const fail = (reply: FastifyReply, status: number, body: ApiError) => reply.code(status).send(body);

export const encodeCursor = (c: PullCursor) => Buffer.from(JSON.stringify({ v: 2, ...c })).toString('base64url');
/** Postgres bigint's largest value: a bigger change number is junk (400), not a database error. */
const MAX_SEQ = 9223372036854775807n;
/**
 * A cursor this API made: the change number and key to continue after (ADR 0030). `restart` for a
 * cursor from before change numbers (a timestamp): that phone pulls again from the start, which is
 * safe (last write wins on the phone). Null for junk.
 */
export function decodeCursor(text: string): PullCursor | 'restart' | null {
  try {
    const c = JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) as { v?: unknown; seq?: unknown; key?: unknown; at?: unknown };
    if (c.v === 2 && typeof c.seq === 'string' && /^\d{1,19}$/.test(c.seq) && BigInt(c.seq) <= MAX_SEQ && typeof c.key === 'string') return { seq: c.seq, key: c.key };
    if (c.v === undefined && typeof c.at === 'string' && typeof c.key === 'string' && !Number.isNaN(Date.parse(c.at))) return 'restart';
    return null;
  } catch {
    return null;
  }
}

/**
 * GET /exercises?since=<catalogue version>: catalogue rows changed after that version.
 * POST /sync/push: the device's outbox (ADR 0008). Every document is checked against its
 *   entity's schema here; the database applies the valid ones with last-write-wins.
 * GET /sync/pull?cursor=: the caller's own records changed after the cursor.
 */
export interface LibraryHooks {
  /**
   * Workouts the caller's push just stored (or deleted). Friends features hang off this: tags and
   * record notifications (ADR 0029). Runs after the reply; a failure only loses a notification.
   */
  afterWorkouts?: (userId: string, workoutIds: string[], log: FastifyBaseLogger) => Promise<void>;
}

export const libraryRoutes =
  (store: LibraryStore, hooks: LibraryHooks = {}): FastifyPluginAsync =>
  async (app) => {
    app.get('/exercises', async (req, reply): Promise<CatalogPullResponse | void> => {
      const raw = (req.query as { since?: string }).since ?? '0';
      const since = Number(raw);
      if (!/^\d{1,9}$/.test(raw) || !Number.isSafeInteger(since)) {
        return fail(reply, 400, { error: 'bad_request', code: 'invalid', message: 'since must be a catalogue version' });
      }
      return store.catalog(req.auth.token, since);
    });

    app.post('/sync/push', async (req, reply): Promise<SyncPushResponse | void> => {
      const parsed = syncPushRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return fail(reply, 400, { error: 'bad_request', code: 'invalid', message: parsed.error.issues[0]?.message ?? 'Invalid push' });
      }
      const results: SyncPushResponse['results'] = [];
      const valid: PushChange[] = [];
      for (const c of parsed.data.changes) {
        // A delete may carry the record's last document, so the server can keep a tombstone of a
        // record it never saw (created and deleted while offline). Without one it is a plain delete.
        if (c.op === 'delete' && c.doc == null) {
          valid.push({ ...c, doc: null });
          continue;
        }
        const doc = SYNC_ENTITIES[c.entity].safeParse(c.doc);
        if (!doc.success) {
          const issue = doc.error.issues[0];
          results.push({ seq: c.seq, status: 'rejected', error: `${issue?.path.join('.') || c.entity}: ${issue?.message ?? 'invalid'}` });
        } else if (syncIdOf(c.entity, doc.data) !== c.id) {
          results.push({ seq: c.seq, status: 'rejected', error: 'id does not match the document' });
        } else {
          valid.push({ ...c, doc: doc.data });
        }
      }
      if (valid.length) results.push(...(await store.push(req.auth.token, valid)));
      const stored = new Set(results.filter((r) => r.status === 'ok').map((r) => r.seq));
      const workouts = [...new Set(valid.filter((c) => c.entity === 'workout' && stored.has(c.seq)).map((c) => c.id))];
      if (workouts.length && hooks.afterWorkouts) {
        hooks.afterWorkouts(req.auth.claims.sub, workouts, req.log).catch((err: unknown) => req.log.warn({ err }, 'after-push hook failed'));
      }
      return { results: results.sort((a, b) => a.seq - b.seq) };
    });

    app.get('/sync/pull', async (req, reply): Promise<SyncPullResponse | void> => {
      const raw = (req.query as { cursor?: string }).cursor;
      const decoded = raw ? decodeCursor(raw) : null;
      if (raw && !decoded) return fail(reply, 400, { error: 'bad_request', code: 'invalid', message: 'Bad cursor' });
      const after = decoded === 'restart' ? null : decoded;
      const rows = await store.pull(req.auth.token, after, SYNC_PULL_LIMIT);
      const last = rows.at(-1);
      return {
        records: rows.map((r) => ({
          entity: r.entity,
          id: r.id,
          doc: r.doc,
          updatedAt: new Date(r.updated_at).toISOString(),
          deleted: r.deleted,
        })),
        cursor: last ? encodeCursor({ seq: String(last.seq), key: last.key }) : decoded === 'restart' ? null : (raw ?? null),
        more: rows.length === SYNC_PULL_LIMIT,
      };
    });
  };
