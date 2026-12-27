import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { WHATS_NEW as RELEASED } from '../deploy/release.mjs';
import { WHATS_NEW, problem } from './whats-new.mjs';

const e = (id) => ({ id, date: '2026-12-27', items: ['Something'] });

test('an app change needs a new entry; tests, docs and the server alone do not', () => {
  const files = ['apps/mobile/src/ui/Text.tsx'];
  assert.match(problem({ files, before: [e(3)], now: [e(3)] }), /no new entry\. Add one at the top, id 4/);
  assert.equal(problem({ files, before: [e(3)], now: [e(4), e(3)] }), null);
  assert.equal(problem({ files, before: null, now: [e(1)] }), null, 'the first one ever');
  assert.equal(problem({ files: ['apps/mobile/src/ui/Text.test.ts', 'docs/ci-cd.md', 'apps/api/src/app.ts'], before: [e(3)], now: [e(3)] }), null);
  assert.match(problem({ files: [], before: null, now: [e(5), e(3)] }), /each id one more/);
});

test('the file it guards is the one releases read, and it is in order', () => {
  assert.equal(WHATS_NEW, RELEASED);
  assert.equal(problem({ files: [], before: null, now: JSON.parse(readFileSync(new URL(`../../${WHATS_NEW}`, import.meta.url), 'utf8')) }), null);
});
