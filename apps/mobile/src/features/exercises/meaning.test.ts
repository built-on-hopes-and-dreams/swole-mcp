import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AGREEMENT_PROBES, EMBEDDING_MODEL, exerciseSchema, exerciseSearchText, packVector, textHash, type Exercise, type VectorPack } from '@swole/shared';
import { catalogOf, testEngine } from '../../../test/node-sqlite';
import { applyRelease } from '../../data/catalog';
import { createExerciseLibrary } from './library';
import { checkAgreement, createMeaningStore, embedOwnExercises, embedSaved, serialEmbedder, type Embedder } from './meaning';

const dims = EMBEDDING_MODEL.dims;
/** A fake model: a fixed pseudo-random vector per text, so "same text" means "same vector". */
const fakeVector = (text: string): Float32Array => {
  let s = Number.parseInt(textHash(text), 16) || 1;
  return Float32Array.from({ length: dims }, () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1);
};
const fakeEmbedder = (model: string = EMBEDDING_MODEL.id): Embedder & { calls: string[] } => {
  const calls: string[] = [];
  return { model, calls, embed: async (t) => (calls.push(t), fakeVector(t)) };
};
const ex = (id: string, over: Partial<Exercise> = {}): Exercise =>
  exerciseSchema.parse({ id, name: id, metrics: ['load', 'reps'], muscles: [{ slug: 'chest', share: 1 }], ...over });

function setup(rows: Exercise[], packRows = rows) {
  const pack: VectorPack = {
    model: EMBEDDING_MODEL.id,
    dims,
    version: 1,
    rows: Object.fromEntries(packRows.map((e) => [e.id, { ...packVector(fakeVector(exerciseSearchText(e))), textHash: textHash(exerciseSearchText(e)) }])),
    probes: AGREEMENT_PROBES.map((text) => ({ text, vector: packVector(fakeVector(text)) })),
  };
  const { engine } = testEngine(randomUUID(), { catalog: [catalogOf(rows, { vectors: pack.rows, model: pack.model })] });
  const library = createExerciseLibrary(engine);
  return { engine, library, pack, store: createMeaningStore(engine) };
}

test('catalogue rows use the shipped vector; the query scores best against its own text', () => {
  const { library, store } = setup([ex('cat-bench', { name: 'Bench Press' }), ex('cat-row', { name: 'Cable Row' })]);
  const index = store.index(library.all());
  assert.equal(index.size, 2);
  const benchText = exerciseSearchText(library.get('cat-bench')!);
  const scores = index.scores(fakeVector(benchText));
  assert.ok(scores.get('cat-bench')! > 0.99);
  assert.ok(scores.get('cat-row')! < 0.5);
});

test('a shipped vector whose text changed is not used', () => {
  const old = ex('cat-bench', { name: 'Bench' });
  const { library, store } = setup([ex('cat-bench', { name: 'Bench Press' })], [old]);
  assert.equal(store.index(library.all()).size, 0);
});

test('vectors of another model give nothing', () => {
  const { engine, library } = setup([ex('cat-bench')]);
  assert.equal(createMeaningStore(engine, 'other-model').index(library.all()).size, 0);
});

test('a catalogue row changed after install is found by the vector the server sent with it', () => {
  const { engine, library, store } = setup([ex('cat-bench', { name: 'Bench' })]);
  assert.equal(store.index(library.all()).size, 1);
  const changed = ex('cat-bench', { name: 'Flat Bench Press' });
  const added = ex('cat-new', { name: 'Landmine Press' });
  const old = ex('cat-old');
  const sent = (e: Exercise, text = exerciseSearchText(e)) => ({ ...packVector(fakeVector(text)), textHash: textHash(text) });
  const release = catalogOf([changed, added, old], {
    version: 2,
    model: EMBEDDING_MODEL.id,
    vectors: { 'cat-bench': sent(changed), 'cat-new': sent(added), 'cat-old': sent(old, 'a text it is not') },
  });
  // The new row's vector came from another model.
  const rows = release.tables.exercise_search_vectors!.map((v) => (v.exercise_id === 'cat-new' ? { ...v, model: 'other-model' } : v));
  applyRelease(engine.sql, { ...release, since: 1, tables: { ...release.tables, exercise_search_vectors: rows } });
  const index = store.index(library.all());
  // Only the bench row has a vector from this model made from its current text.
  assert.equal(index.size, 1);
  assert.ok(index.scores(fakeVector(exerciseSearchText(changed))).get('cat-bench')! > 0.99);
});

test('a stored vector the app cannot read throws, never a search that quietly lacks it (ADR 0031)', () => {
  const { engine, library, store } = setup([ex('cat-bench')]);
  const release = catalogOf([ex('cat-junk')], {
    version: 2,
    model: EMBEDDING_MODEL.id,
    vectors: { 'cat-junk': { scale: 1, data: '!!', textHash: textHash(exerciseSearchText(ex('cat-junk'))) } },
  });
  applyRelease(engine.sql, { ...release, since: 1 });
  assert.throws(() => store.index(library.all()));
});

test('own exercises are embedded on the phone once, and again after a rename', async () => {
  const { library, store } = setup([ex('cat-bench')]);
  const mine = await library.saveCustom({
    name: 'Landmine Press', columns: { metrics: ['load', 'reps'], body: 'none' }, oneSideAtATime: false,
    muscles: [{ slug: 'chest', share: 1 }], equipment: ['barbell'], description: '',
  });
  const embedder = fakeEmbedder();
  assert.equal(await embedOwnExercises(store, library.all(), embedder), 1);
  assert.equal(store.index(library.all()).size, 2);
  assert.equal(await embedOwnExercises(store, library.all(), embedder), 0);
  await library.saveCustom({
    id: mine.id, name: 'Landmine Chest Press', columns: { metrics: ['load', 'reps'], body: 'none' }, oneSideAtATime: false,
    muscles: [{ slug: 'chest', share: 1 }], equipment: ['barbell'], description: '',
  });
  assert.equal(store.toEmbed(library.all()).length, 1);
  assert.equal(await embedOwnExercises(store, library.all(), embedder), 1);
  assert.equal(embedder.calls.length, 2);
});

test('embedding stops when aborted', async () => {
  const { library, store } = setup([]);
  for (const name of ['A move', 'B move']) {
    await library.saveCustom({ name, columns: { metrics: ['reps'], body: 'none' }, oneSideAtATime: false, muscles: [], equipment: [], description: '' });
  }
  const ac = new AbortController();
  ac.abort();
  assert.equal(await embedOwnExercises(store, library.all(), fakeEmbedder(), ac.signal), 0);
});

test('agreement: the same model agrees; another model or drifted vectors do not', async () => {
  const { pack } = setup([]);
  assert.deepEqual(await checkAgreement(pack, fakeEmbedder()), []);
  assert.equal((await checkAgreement(pack, fakeEmbedder('other'))).length, AGREEMENT_PROBES.length);
  const drift: Embedder = { model: EMBEDDING_MODEL.id, embed: async (t) => (t === 'db chest' ? fakeVector('x') : fakeVector(t)) };
  assert.deepEqual(await checkAgreement(pack, drift), ['db chest']);
  assert.equal((await checkAgreement({ ...pack, probes: [] }, fakeEmbedder())).length, 1);
});

test('serialEmbedder runs one call at a time, in order, and a failure stays with its caller', async () => {
  let live = 0;
  let most = 0;
  const order: string[] = [];
  const inner: Embedder = {
    model: 'm',
    embed: async (text) => {
      live++;
      most = Math.max(most, live);
      await new Promise((r) => setTimeout(r, 5));
      order.push(text);
      live--;
      if (text === 'bad') throw new Error('model failed');
      return new Float32Array([text.length]);
    },
  };
  const e = serialEmbedder(inner);
  const results = await Promise.allSettled([e.embed('a'), e.embed('bad'), e.embed('ccc')]);
  assert.equal(most, 1);
  assert.deepEqual(order, ['a', 'bad', 'ccc']);
  assert.equal(results[1]!.status, 'rejected');
  assert.equal(results[2]!.status, 'fulfilled');
  assert.equal(e.model, 'm');
});

test('a saved exercise is embedded at once, and found by meaning without the background pass', async () => {
  const { library, store } = setup([ex('cat-bench')]);
  const saved = await library.saveCustom({
    name: 'Landmine Press', columns: { metrics: ['load', 'reps'], body: 'none' }, oneSideAtATime: false,
    muscles: [{ slug: 'chest', share: 1 }], equipment: ['barbell'], description: '',
  });
  const mine = library.get(saved.id)!;
  const embedder = fakeEmbedder();
  assert.equal(await embedSaved(store, mine, embedder), true);
  const scores = store.index(library.all()).scores(fakeVector(exerciseSearchText(mine)));
  assert.ok(Math.abs(scores.get(mine.id)! - 1) < 1e-3);
  // Already embedded for this text: neither this nor the background pass calls the model again.
  assert.equal(await embedSaved(store, mine, embedder), false);
  assert.equal(await embedOwnExercises(store, library.all(), embedder), 0);
  assert.equal(embedder.calls.length, 1);
});

test('a save and the background pass at the same moment embed the new exercise once', async () => {
  const { library, store } = setup([ex('cat-bench')]);
  const saved = await library.saveCustom({
    name: 'Sled Push', columns: { metrics: ['load', 'reps'], body: 'none' }, oneSideAtATime: false,
    muscles: [{ slug: 'quads', share: 1 }], equipment: [], description: '',
  });
  const mine = library.get(saved.id)!;
  const embedder = fakeEmbedder();
  const [a, b] = await Promise.all([embedSaved(store, mine, embedder), embedOwnExercises(store, library.all(), embedder)]);
  assert.equal(Number(a) + b, 1);
  assert.equal(embedder.calls.length, 1);
});

test('serialEmbedder close waits for the call under way and refuses new ones', async () => {
  let finish!: (v: Float32Array) => void;
  const inner: Embedder = { model: 'm', embed: () => new Promise<Float32Array>((r) => (finish = r)) };
  const e = serialEmbedder(inner);
  const running = e.embed('squat');
  await new Promise((r) => setTimeout(r, 0));
  let closed = false;
  const closing = e.close().then(() => (closed = true));
  const late = e.embed('row');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(closed, false, 'not freed under a running call');
  finish(Float32Array.of(1, 2));
  assert.deepEqual(Array.from(await running), [1, 2]);
  await closing;
  assert.equal(closed, true);
  await assert.rejects(late);
});
