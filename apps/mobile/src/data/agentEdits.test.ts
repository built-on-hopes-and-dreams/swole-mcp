import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SyncRecord } from '@swole/shared';
import { EDITING_TIMEOUT_MS, NO_SHOWN_EDIT, TAG_MS, createAgentEdits, diffPaths, shownExpire, shownOnEdit, shownRelease, shownReplay, tagHolder, touches } from './agentEdits';

const V1 = '2026-12-17T08:00:00.000Z';
const V2 = '2026-12-17T08:05:00.000Z';

function clock() {
  let now = 0;
  const due: { at: number; fn: () => void; id: number }[] = [];
  let n = 0;
  return {
    now: () => now,
    setTimeout: (fn: () => void, ms: number) => {
      const id = ++n;
      due.push({ at: now + ms, fn, id });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout: (t: ReturnType<typeof setTimeout>) => {
      const i = due.findIndex((d) => d.id === (t as unknown as number));
      if (i >= 0) due.splice(i, 1);
    },
    advance(ms: number) {
      now += ms;
      for (const d of due.filter((x) => x.at <= now)) {
        due.splice(due.indexOf(d), 1);
        d.fn();
      }
    },
  };
}

const tpl = (name: string, sets: { id: string; reps: number }[]) => ({ id: 't1', name, exercises: [{ id: 'e1', exerciseId: 'bench', sets }] });
const rec = (doc: unknown, by: string | null, deleted = false): SyncRecord => ({ entity: 'template', id: 't1', doc, updatedAt: V2, deleted, by });

test('diff: changed leaves, by id inside lists', () => {
  const a = tpl('Push', [{ id: 's1', reps: 5 }, { id: 's2', reps: 5 }]);
  assert.deepEqual(diffPaths(a, a), []);
  assert.deepEqual(diffPaths(a, tpl('Push day', a.exercises[0]!.sets)), ['name']);
  assert.deepEqual(diffPaths(a, tpl('Push', [{ id: 's1', reps: 5 }, { id: 's2', reps: 8 }])), ['exercises/e1/sets/s2/reps']);
  // A set put in front marks the new one only, not every set after it.
  assert.deepEqual(diffPaths(a, tpl('Push', [{ id: 's0', reps: 3 }, ...a.exercises[0]!.sets])), ['exercises/e1/sets/s0']);
  assert.deepEqual(diffPaths(a, tpl('Push', [{ id: 's1', reps: 5 }])), ['exercises/e1/sets/s2'], 'a removed set');
  assert.deepEqual(diffPaths(a, tpl('Push', [{ id: 's2', reps: 5 }, { id: 's1', reps: 5 }])), ['exercises/e1/sets/s2', 'exercises/e1/sets/s1'], 'moved');
  // Lists without ids go by position; a new or gone document is the whole of it.
  assert.deepEqual(diffPaths({ tags: ['a', 'b'] }, { tags: ['a', 'c'] }), ['tags/1']);
  assert.deepEqual(diffPaths(null, a), ['']);
  assert.deepEqual(diffPaths(a, null), ['']);
});

test('touches and the field that carries the tag', () => {
  assert.ok(touches('exercises/e1', 'exercises/e1/sets/s2/reps'), 'a change inside a card');
  assert.ok(touches('exercises/e1/sets/s2', 'exercises/e1'), 'a new exercise lights its sets');
  assert.ok(!touches('exercises/e1/sets/s1', 'exercises/e1/sets/s2/reps'));
  assert.ok(!touches('name', 'note'));
  assert.ok(touches('', 'note') && touches('note', ''), 'a whole-document change or a whole-document mark');
  const marks = ['name', 'exercises/e1', 'exercises/e1/sets/s1', 'exercises/e1/sets/s2'];
  assert.equal(tagHolder(marks, ['updatedAt', 'exercises/e1/sets/s2/reps']), 'exercises/e1/sets/s2', 'the first change shown, at its closest field');
  assert.equal(tagHolder(marks, ['exercises/e1']), 'exercises/e1');
  assert.equal(tagHolder(['exercises/e1/sets/s1', 'exercises/e1/sets/s2'], ['exercises/e1']), 'exercises/e1/sets/s1', 'first field inside');
  assert.equal(tagHolder(marks, ['updatedAt']), null, 'nothing on screen shows it');
});

test('editing: shown from the hint until the change lands, then the change with who made it', () => {
  const c = clock();
  let stored: string | null = V1;
  const edits = createAgentEdits({ versionOf: () => stored, ...c });
  let heard = 0;
  edits.subscribe('template', 't1', () => heard++);
  edits.hint({ by: 'Claude', docs: [{ entity: 'template', id: 't1', base: V1 }] });
  assert.deepEqual(edits.get('template', 't1'), { editing: 'Claude', edit: null, latestBy: null });
  assert.equal(edits.get('template', 't2').editing, null);
  stored = V2;
  const before = tpl('Push', [{ id: 's1', reps: 5 }]);
  edits.applied(rec(tpl('Push', [{ id: 's1', reps: 6 }]), 'Claude'), before, false);
  const v = edits.get('template', 't1');
  assert.equal(v.editing, null);
  assert.deepEqual([v.edit?.by, v.edit?.paths], ['Claude', ['exercises/e1/sets/s1/reps']]);
  assert.equal(heard, 2);
  c.advance(TAG_MS - 1);
  assert.equal(edits.get('template', 't1').edit?.by, 'Claude');
  c.advance(1);
  assert.deepEqual(edits.get('template', 't1'), { editing: null, edit: null, latestBy: 'Claude' }, 'the tag goes; who made the version stays');
  const heardBefore = heard;
  c.advance(EDITING_TIMEOUT_MS);
  assert.equal(heard, heardBefore, 'the editing timer was stopped when the change landed, not left to fire');
});

test("editing: a late hint is ignored, a refused write times out, and the user's own changes show nothing", () => {
  const c = clock();
  const edits = createAgentEdits({ versionOf: () => V2, ...c });
  edits.hint({ by: 'Claude', docs: [{ entity: 'template', id: 't1', base: V1 }] });
  assert.equal(edits.get('template', 't1').editing, null, 'the phone already has a newer version');
  edits.hint({ by: 'Claude', docs: [{ entity: 'template', id: 't1', base: '2026-12-17T08:05:00Z' }] });
  assert.equal(edits.get('template', 't1').editing, 'Claude', 'the same instant written another way');
  c.advance(EDITING_TIMEOUT_MS);
  assert.equal(edits.get('template', 't1').editing, null);
  edits.hint({ by: 'Claude', docs: [{ entity: 'template', id: 't1', base: V2 }] });
  edits.applied(rec(tpl('Mine', []), null), tpl('Push', []), false);
  assert.deepEqual(edits.get('template', 't1'), { editing: null, edit: null, latestBy: null }, 'another phone of the user: no tag, and the version is not an agent\'s');
  const fresh = createAgentEdits({ versionOf: () => null, ...c });
  fresh.hint({ by: 'Claude', docs: [{ entity: 'template', id: 't9', base: null }] });
  assert.equal(fresh.get('template', 't9').editing, 'Claude', 'a new document: no version on either side');
});

test('editing: two changes in a row each get their own key; a delete is the whole document', () => {
  const edits = createAgentEdits({ versionOf: () => null, ...clock() });
  edits.applied(rec(tpl('A', []), 'Claude'), tpl('B', []), false);
  const first = edits.get('template', 't1').edit!.key;
  edits.applied(rec(null, 'Claude', true), tpl('A', []), false);
  const second = edits.get('template', 't1').edit!;
  assert.notEqual(second.key, first);
  assert.deepEqual(second.paths, ['']);
  assert.deepEqual([edits.get('template', 't1').edit!.added, second.added], [false, false], 'an edit and a delete are not adds');
});

test('a screen with unsaved changes holds the change until Load it, and drops it on keep', () => {
  const e1 = { by: 'Claude', paths: ['name'], key: 1, added: false, at: 0 };
  const e2 = { by: 'Claude', paths: ['note'], key: 2, added: false, at: 0 };
  let s = shownOnEdit(NO_SHOWN_EDIT, e1, false);
  assert.equal(s.shown, e1);
  assert.equal(shownOnEdit(s, e1, false), s, 'one change shows once');
  s = shownOnEdit(shownExpire(s, 1), e2, true);
  assert.deepEqual([s.shown, s.held], [null, e2], 'held while the user has changes');
  assert.deepEqual([shownReplay(s).shown, shownReplay(s).held], [e2, null], 'Load it shows it');
  assert.deepEqual([shownRelease(s).shown, shownRelease(s).held], [null, null], 'keep mine drops it');
  assert.equal(shownExpire(shownReplay(s), 1).shown, e2, 'only its own timer ends it');
});

test('adding: a new document shows in its list from the hint until it lands, or until the hint times out', () => {
  const c = clock();
  const edits = createAgentEdits({ versionOf: () => null, ...c });
  let heard = 0;
  edits.subscribeAdding('template', () => heard++);
  edits.hint({ by: 'Claude', docs: [{ entity: 'template', id: 't1', base: null }, { entity: 'routine', id: 'r1', base: V1 }] });
  assert.deepEqual(edits.adding('template'), [{ id: 't1', by: 'Claude' }]);
  assert.deepEqual(edits.adding('routine'), [], 'a change to a document the phone holds is an edit, not an add');
  edits.applied(rec(tpl('Push', []), 'Claude'), null, false);
  assert.deepEqual(edits.adding('template'), []);
  assert.equal(edits.get('template', 't1').edit?.added, true, 'its row says "added"');
  assert.equal(heard, 2);
  edits.hint({ by: 'Claude', docs: [{ entity: 'template', id: 't2', base: null }] });
  c.advance(EDITING_TIMEOUT_MS);
  assert.deepEqual(edits.adding('template'), [], 'a refused write stops showing');
});

test('a first pull (quiet) ends "is editing" and "is adding" at once and lights nothing', () => {
  const c = clock();
  const edits = createAgentEdits({ versionOf: () => null, ...c });
  edits.hint({ by: 'Claude', docs: [{ entity: 'template', id: 't1', base: null }] });
  edits.applied(rec(tpl('Push', []), 'Claude'), null, true);
  assert.deepEqual(edits.adding('template'), []);
  assert.deepEqual(edits.get('template', 't1'), { editing: null, edit: null, latestBy: null });
});
