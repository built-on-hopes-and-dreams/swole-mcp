import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from '../../test/node-sqlite';

const outbox = (db: ReturnType<typeof testDb>) => db.sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM outbox')!.n;
const queue = (db: ReturnType<typeof testDb>, id: string) =>
  db.sql.runSync("INSERT INTO outbox (entity, entity_id, op, doc, updated_at, next_try_at) VALUES ('templates', ?, 'upsert', '{}', 'x', 0)", id);

test('write: listeners and afterCommit run once, after the outermost commit', () => {
  const db = testDb();
  const log: string[] = [];
  db.subscribe(['outbox'], () => log.push(`heard ${outbox(db)}`));
  db.write(() => {
    queue(db, 'a');
    db.changed('outbox');
    db.afterCommit(() => log.push(`after ${outbox(db)}`));
    db.write(() => {
      queue(db, 'b');
      db.changed('outbox');
    });
    log.push('end of task');
  });
  assert.deepEqual(log, ['end of task', 'heard 2', 'after 2']);
});

test('write: a rolled-back write tells no one and drops its afterCommit', () => {
  const db = testDb();
  const log: string[] = [];
  db.subscribe(['outbox'], () => log.push('heard'));
  assert.throws(() =>
    db.write(() => {
      queue(db, 'a');
      db.changed('outbox');
      db.afterCommit(() => log.push('after'));
      throw new Error('boom');
    }),
  );
  assert.equal(outbox(db), 0);
  assert.deepEqual(log, []);
});

test('write: an inner failure the outer task catches undoes only the inner part', () => {
  const db = testDb();
  const log: string[] = [];
  db.write(() => {
    queue(db, 'kept');
    db.afterCommit(() => log.push('outer after'));
    try {
      db.write(() => {
        queue(db, 'undone');
        db.afterCommit(() => log.push('inner after'));
        throw new Error('inner');
      });
    } catch {}
  });
  const ids = db.sql.getAllSync<{ entity_id: string }>('SELECT entity_id FROM outbox').map((r) => r.entity_id);
  assert.deepEqual(ids, ['kept']);
  assert.deepEqual(log, ['outer after']);
});

test('write: a listener that throws does not fail the committed write or skip other listeners', () => {
  const db = testDb();
  const errors: unknown[] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => errors.push(a);
  try {
    let second = 0;
    db.subscribe(['outbox'], () => {
      throw new Error('bad listener');
    });
    db.subscribe(['outbox'], () => second++);
    db.write(() => {
      queue(db, 'a');
      db.changed('outbox');
    });
    assert.equal(second, 1);
    assert.equal(errors.length, 1);
  } finally {
    console.error = orig;
  }
});
