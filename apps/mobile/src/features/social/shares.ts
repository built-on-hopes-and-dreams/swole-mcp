import { shareContentKey, shareSchema, workoutSchema, type Share, type ShareKind } from '@swole/shared';
import { useLocal } from '../../data/db';
import type { LocalDb } from '../../data/local';
import { enqueue } from '../../data/outbox';
import { useUserScope } from '../../user/UserScope';

/**
 * The user's posts (ADR 0029). A share is a small document pointing at their own workout, synced
 * like any other: written here first, then pushed. Friends never get a copy of it; the server
 * builds what they see from the workout at read time, so an edited workout shows its edit and a
 * deleted one takes its shares down.
 */
export interface ShareInput {
  kind: ShareKind;
  workoutId: string;
  exerciseInstanceId: string | null;
  setId: string | null;
  caption: string;
  audience: Share['audience'];
  includeNote: boolean;
  hideWeights: boolean;
}

export interface ShareStore {
  create: (input: ShareInput) => Share;
  remove: (id: string) => void;
}

const parse = (doc: string): Share | null => {
  const r = shareSchema.safeParse(JSON.parse(doc));
  return r.success ? r.data : null;
};

const live = (db: LocalDb, id: string): Share | null => {
  const r = db.sql.getFirstSync<{ doc: string }>('SELECT doc FROM shares WHERE id = ? AND deleted_at IS NULL', id);
  return r ? parse(r.doc) : null;
};

export function createShareStore(db: LocalDb, o: { uuid: () => string; kick: () => void; now?: () => string }): ShareStore {
  const now = o.now ?? (() => new Date().toISOString());
  const done = () => {
    db.changed('shares', 'outbox');
    db.afterCommit(o.kick);
  };
  return {
    create(input) {
      const t = now();
      // What friends see of the workout now; a later edit changes it and marks the share "edited".
      const row = db.sql.getFirstSync<{ doc: string }>('SELECT doc FROM workouts WHERE id = ?', input.workoutId);
      const source = row ? workoutSchema.safeParse(JSON.parse(row.doc)).data : undefined;
      const base = shareSchema.parse({ ...input, id: o.uuid(), createdAt: t, updatedAt: t });
      const share = { ...base, contentKey: source ? shareContentKey(source, base) : '' };
      db.write(() => {
        db.sql.runSync(
          'INSERT INTO shares (id, workout_id, doc, updated_at, deleted_at) VALUES (?, ?, ?, ?, NULL)',
          share.id,
          share.workoutId,
          JSON.stringify(share),
          t,
        );
        enqueue(db, { entity: 'share', id: share.id, op: 'upsert', doc: share, updatedAt: t });
      });
      done();
      return share;
    },
    remove(id) {
      const cur = live(db, id);
      if (!cur) return;
      const t = now();
      db.write(() => {
        db.sql.runSync('UPDATE shares SET deleted_at = ?, updated_at = ? WHERE id = ?', t, t, id);
        enqueue(db, { entity: 'share', id, op: 'delete', doc: cur, updatedAt: t });
      });
      done();
    },
  };
}

/** The user's live shares of one workout, newest first. Local db: instant. */
export function useSharesOf(workoutId: string): Share[] {
  const { db } = useUserScope();
  return useLocal(
    db,
    ['shares'],
    (sql) =>
      sql
        .getAllSync<{ doc: string }>('SELECT doc FROM shares WHERE workout_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC', workoutId)
        .flatMap((r) => parse(r.doc) ?? []),
    [workoutId],
  );
}
