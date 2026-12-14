import type { SyncEntity } from '@swole/shared';
import type { LocalDb } from './local';

/**
 * Queue a change for the server (ADR 0008). Call inside the same transaction as the local write,
 * so a change can't be saved without being queued. A newer change to the same record replaces a
 * queued older one (the doc is the whole record, last write wins).
 */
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
