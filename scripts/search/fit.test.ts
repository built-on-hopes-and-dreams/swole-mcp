// How well search does on the sets that nothing is trained or fitted on (ADR 0118): a change that makes it worse fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { report } from './fit.ts';

const LEAST = {
  exercises: { names: { first: 0.93, top3: 0.96 }, meaning: { first: 0.8, top3: 0.88 } },
  foods: { names: { first: 0.9, top3: 0.95 }, meaning: { first: 0.5, top3: 0.68 } },
} as const;
for (const library of ['exercises', 'foods'] as const)
  test(`${library}: names and meanings nobody tuned on are still found`, () => {
    const r = report(library);
    for (const set of ['names', 'meaning'] as const) {
      const [got, least] = [r[set]!, LEAST[library][set]];
      assert.ok(got.first / got.of >= least.first && got.top3 / got.of >= least.top3, `${set}: ${JSON.stringify(got)}`);
      assert.ok(got.broke5 <= 0.05, `${set}: ${got.broke5} of the first five break what was asked`);
    }
  });

test('no search that measures is one that teaches or fits', () => {
  const json = (p: string) => JSON.parse(readFileSync(p, 'utf8')) as { q: string }[];
  const plain = (q: string) => q.toLowerCase().trim();
  for (const library of ['exercises', 'foods']) {
    const dir = `data/search/${library}`;
    assert.ok(existsSync(`${dir}/examples.jsonl`));
    const taught = new Set([...readFileSync(`${dir}/examples.jsonl`, 'utf8').trim().split('\n').map((l) => plain((JSON.parse(l) as { q: string }).q)), ...json(`${dir}/practice.json`).map((x) => plain(x.q))]);
    assert.deepEqual(json(`${dir}/intent-test.json`).filter((x) => taught.has(plain(x.q))).map(() => 'one'), [], library);
  }
});
