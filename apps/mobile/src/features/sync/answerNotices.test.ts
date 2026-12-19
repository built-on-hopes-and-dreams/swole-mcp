// The server's answer notices the user hears (build spec §5.6): a replaced edit named in their words
// with a tap that undoes it, and a renamed template.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseSchema, type Notice } from '@swole/shared';
import { catalogOf, testEngine } from '../../../test/node-sqlite';
import { writeMeta } from '../../data/schema';
import { createNotices } from '../../ui/notice/notices';
import { answerNotice, columnWords, postAnswerNotices } from './answerNotices';

const ME = '00000000-0000-4000-8000-000000000001';
const CATALOG = [catalogOf([exerciseSchema.parse({ id: 'cat-bench', name: 'Bench press', metrics: ['load', 'reps'] })])];

test('columns in the user words', () => {
  assert.equal(columnWords('m_load'), 'weight');
  assert.equal(columnWords('m_reps'), 'reps');
  assert.equal(columnWords('rest_s'), 'rest');
  assert.equal(columnWords('note'), 'note');
});

test('"Your change replaced Claude\'s edit to Bench press weight": posted on the answer; a tap undoes the change', async () => {
  let notice: Notice | null = null;
  const { engine, sql } = testEngine(ME, {
    catalog: CATALOG,
    transport: {
      register: async () => ({ clientId: 'c', lastMutationId: 0 }),
      push: async (b) => ({
        results: b.mutations.map((m) => ({ id: m.id, status: 'committed' as const, seq: 1, notices: m.command === 'update_template_set' && notice ? [notice] : [] })),
        lastMutationId: b.mutations.at(-1)!.id,
      }),
    },
  });
  writeMeta(sql, 'registered', '1');
  const t = (await engine.run<{ template: { id: string } }>('create_template', { name: 'Push', exercises: [{ exerciseId: 'cat-bench', sets: [{ values: { load: 60, reps: 5 } }] }] })).output.template;
  const [set] = engine.read('template_sets', { template_id: t.id });
  const setId = set!.id as string;
  const { changeId } = await engine.run('update_template_set', { setId, values: { load: 70 } });
  notice = { code: 'overwrote', message: 'Your change replaced Claude edit', detail: { table: 'template_sets', key: { owner_id: ME, id: setId }, column: 'm_load', previous: 65, by: 'Claude' } };
  assert.deepEqual(answerNotice(engine, changeId!, notice), { key: `overwrote:${changeId}:template_sets:m_load`, title: "Your change replaced Claude's edit", body: 'to Bench press weight · Tap to undo', undo: true });

  const queue = createNotices();
  const said: string[] = [];
  postAnswerNotices(engine, queue, (s) => said.push(s));
  await engine.sync();
  const shown = queue.getState().queue[0]!;
  assert.equal(shown.title, "Your change replaced Claude's edit");
  assert.equal(said.length, 1, 'read out for screen readers');
  shown.onPress!();
  await engine.settled();
  assert.equal(engine.read('template_sets', { id: setId })[0]?.m_load, 60, 'Undo took the change back');
});

test('a renamed template is said in the server words', () => {
  const { engine } = testEngine(ME);
  const n = answerNotice(engine, 'c1', { code: 'renamed', message: 'Another template is called "Push", so this one is called "Push 2".' });
  assert.deepEqual(n, { key: 'renamed:c1', title: 'Renamed', body: 'Another template is called "Push", so this one is called "Push 2".', undo: false });
});
