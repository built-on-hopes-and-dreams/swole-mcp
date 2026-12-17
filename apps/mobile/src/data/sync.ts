import { AppState } from 'react-native';
import { onlineManager } from '@tanstack/react-query';
import { catalogPullResponseSchema, syncPullResponseSchema, syncPushResponseSchema, type SyncChange, type SyncEntity, type SyncRecord } from '@swole/shared';
import { api, ApiError, json } from '../api/client';
import type { LocalDb } from './db';
import { applyCatalogPull, applyOwnRecords, catalogSince, getMeta, setMeta } from './pull';

export { enqueue } from './outbox';

/**
 * Outbox → server (ADR 0008).
 *
 * - `enqueue` (outbox.ts) queues a change in the same transaction as the local write.
 * - One loop at a time. A row leaves the outbox only when the server acks it; failures back off
 *   per row (5 s → 15 min) and never drop data.
 * - After pushing, it pulls (at most every PULL_EVERY_MS): the user's own records changed on
 *   other phones, then catalogue rows newer than the app's copy (data/pull.ts applies them).
 * - `refresh` pulls on the next run whatever the time since the last pull: a live signal that the
 *   server has news, or a catch-up after hints may have been missed (ADR 0030). A refresh asked
 *   for while a pull is under way runs one more pull after it, so a change that commits mid-pull
 *   is never lost.
 */

const BATCH = 50;
const PULL_EVERY_MS = 60_000;
/** A change the server rejected waits this long before it is offered again. */
const PARK_MS = 24 * 60 * 60_000;
const backoffMs = (attempts: number) => Math.min(15 * 60_000, 5_000 * 2 ** Math.max(0, attempts - 1));

interface OutboxRow {
  seq: number;
  entity: SyncEntity;
  entity_id: string;
  op: 'upsert' | 'delete';
  doc: string | null;
  updated_at: string;
  attempts: number;
}

export interface SyncEngine {
  /** Run soon (after a write, on foreground, when back online). Safe to call often. */
  kick: () => void;
  /** Run now and pull too, however recently it last pulled (a live signal, a catch-up, a server change). */
  refresh: () => void;
  /** Attach to app state + network and run. Returns stop. Mounted by UserScope. */
  start: () => () => void;
}

export function createSync(
  db: LocalDb,
  /** Each pulled record stored, with the document it replaced (applyOwnRecords). */
  onApplied: (record: SyncRecord, before: unknown) => void,
): SyncEngine {
  let running = false;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = true;
  let lastPullAt = 0;
  let pullWanted = false;

  async function pull() {
    // A first pull (a new phone, or after the cursor was reset) brings every record the user has,
    // agents' old work included. Those are not edits happening now, so they show no agent effects.
    // Marked done by its own key: an account with nothing synced yet keeps no cursor.
    const first = getMeta(db, 'first_pull_done') == null;
    const applied = first ? () => {} : onApplied;
    let more = true;
    for (let page = 0; page < 50 && more; page++) {
      const cursor = getMeta(db, 'pull_cursor');
      const res = await api(`/sync/pull${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, syncPullResponseSchema);
      db.changed(...applyOwnRecords(db, res.records, res.cursor, applied));
      more = res.more;
    }
    // Done only once it has caught up: a first pull longer than one run goes on as a first pull.
    if (first && !more) db.write(() => setMeta(db, 'first_pull_done', '1'));
    const since = catalogSince(db);
    if (since != null) applyCatalogPull(db, await api(`/exercises?since=${since}`, catalogPullResponseSchema));
    lastPullAt = Date.now();
  }

  const schedule = () => {
    if (timer) clearTimeout(timer);
    const next = db.sql.getFirstSync<{ t: number | null }>('SELECT MIN(next_try_at) AS t FROM outbox')?.t;
    if (next == null || stopped) return;
    timer = setTimeout(kick, Math.max(1_000, next - Date.now()));
  };

  async function run() {
    while (!stopped && onlineManager.isOnline()) {
      const rows = db.sql.getAllSync<OutboxRow>('SELECT * FROM outbox WHERE next_try_at <= ? ORDER BY seq LIMIT ?', Date.now(), BATCH);
      if (rows.length === 0) break;
      const changes: SyncChange[] = rows.map((r) => ({
        seq: r.seq,
        entity: r.entity,
        id: r.entity_id,
        op: r.op,
        doc: r.doc == null ? null : JSON.parse(r.doc),
        updatedAt: r.updated_at,
      }));
      try {
        const { results } = await api('/sync/push', syncPushResponseSchema, json('POST', { changes }));
        db.write(() => {
          for (const r of results) {
            if (r.status === 'ok') db.sql.runSync('DELETE FROM outbox WHERE seq = ?', r.seq);
            else fail(r.seq, r.error ?? 'Rejected by server', 1_000_000, PARK_MS); // parked: kept for a server fix, tried once a day; a new edit replaces it
          }
        });
        db.changed('outbox');
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        db.write(() => rows.forEach((r) => fail(r.seq, message, r.attempts + 1)));
        db.changed('outbox');
        // Offline (status 0) or server trouble: rows are rescheduled; onlineManager / the timer kicks again.
        if (!(e instanceof ApiError) || e.status !== 0) console.warn('[sync] push failed:', message);
        return;
      }
    }
    if (stopped || !onlineManager.isOnline()) return;
    if (!pullWanted && Date.now() - lastPullAt < PULL_EVERY_MS) return;
    // Cleared before the pull starts: a refresh during it sets it again and earns another pull.
    pullWanted = false;
    try {
      await pull();
    } catch (e) {
      pullWanted = true; // the next run (back online, next kick) tries again
      if (!(e instanceof ApiError) || e.status !== 0) console.warn('[sync] pull failed:', e instanceof Error ? e.message : e);
    }
  }

  function fail(seq: number, error: string, attempts: number, waitMs = backoffMs(attempts)) {
    db.sql.runSync(
      'UPDATE outbox SET attempts = ?, last_error = ?, next_try_at = ? WHERE seq = ?',
      attempts,
      error,
      Date.now() + waitMs,
      seq,
    );
  }

  function kick() {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    run()
      .catch(() => {})
      .finally(() => {
        running = false;
        if (again) {
          again = false;
          kick();
        } else schedule();
      });
  }

  return {
    // Never push from inside a write: the push would read rows that may still roll back.
    kick: () => db.afterCommit(kick),
    refresh: () => {
      pullWanted = true;
      kick();
    },
    start: () => {
      stopped = false;
      const appSub = AppState.addEventListener('change', (s) => s === 'active' && kick());
      const netUnsub = onlineManager.subscribe((online) => online && kick());
      kick();
      return () => {
        stopped = true;
        if (timer) clearTimeout(timer);
        appSub.remove();
        netUnsub();
      };
    },
  };
}

/** Pending outbox count + last error, for a quiet "waiting to sync" hint. */
export function outboxStatus(sql: LocalDb['sql']): { pending: number; lastError: string | null } {
  const r = sql.getFirstSync<{ n: number; e: string | null }>('SELECT COUNT(*) AS n, MAX(last_error) AS e FROM outbox');
  return { pending: r?.n ?? 0, lastError: r?.e ?? null };
}
