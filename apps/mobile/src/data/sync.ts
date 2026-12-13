import { AppState } from 'react-native';
import { onlineManager } from '@tanstack/react-query';
import { syncPushResponseSchema, type SyncChange, type SyncEntity } from '@swole/shared';
import { api, ApiError, json } from '../api/client';
import type { LocalDb } from './db';

/**
 * Outbox → server (ADR 0008).
 *
 * - `enqueue` is called inside the same transaction as the local write, so a change can't be saved
 *   without being queued. A newer change to the same record replaces a queued older one (the doc
 *   is the whole record, last write wins).
 * - One loop at a time. A row leaves the outbox only when the server acks it; failures back off
 *   per row (5 s → 15 min) and never drop data.
 */

const BATCH = 50;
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

export function enqueue(db: LocalDb, change: { entity: SyncEntity; id: string; op: 'upsert' | 'delete'; doc: unknown; updatedAt: string }) {
  db.sql.runSync('DELETE FROM outbox WHERE entity = ? AND entity_id = ?', change.entity, change.id);
  db.sql.runSync(
    'INSERT INTO outbox (entity, entity_id, op, doc, updated_at) VALUES (?, ?, ?, ?, ?)',
    change.entity,
    change.id,
    change.op,
    change.doc == null ? null : JSON.stringify(change.doc),
    change.updatedAt,
  );
}

export interface SyncEngine {
  /** Run soon (after a write, on foreground, when back online). Safe to call often. */
  kick: () => void;
  /** Attach to app state + network and run. Returns stop. Mounted by UserScope. */
  start: () => () => void;
}

export function createSync(db: LocalDb): SyncEngine {
  let running = false;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = true;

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
        db.sql.withTransactionSync(() => {
          for (const r of results) {
            if (r.status === 'ok') db.sql.runSync('DELETE FROM outbox WHERE seq = ?', r.seq);
            else fail(r.seq, r.error ?? 'Rejected by server', 1_000_000); // parked; kept for a later fix
          }
        });
        db.changed('outbox');
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        db.sql.withTransactionSync(() => rows.forEach((r) => fail(r.seq, message, r.attempts + 1)));
        db.changed('outbox');
        // Offline (status 0) or server trouble: rows are rescheduled; onlineManager / the timer kicks again.
        if (!(e instanceof ApiError) || e.status !== 0) console.warn('[sync] push failed:', message);
        break;
      }
    }
  }

  function fail(seq: number, error: string, attempts: number) {
    db.sql.runSync(
      'UPDATE outbox SET attempts = ?, last_error = ?, next_try_at = ? WHERE seq = ?',
      attempts,
      error,
      Date.now() + backoffMs(attempts),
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
    kick,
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
