import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { patchTarget, repoManifests, unpinned } from './patched-pins.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));

test('reads a patch file name', () => {
  assert.deepEqual(patchTarget('react-native-health-connect+5.2.0.patch'), { name: 'react-native-health-connect', version: '5.2.0' });
  assert.deepEqual(patchTarget('@scope+pkg+1.0.0.patch'), { name: '@scope/pkg', version: '1.0.0' });
});

test('a range on a patched package is caught', () => {
  assert.equal(unpinned(['a+1.0.0.patch'], [['x', { dependencies: { a: '^1.0.0' } }]]).length, 1);
  assert.equal(unpinned(['a+1.0.0.patch'], [['x', { dependencies: { a: '1.0.0' } }]]).length, 0);
});

test('every patched package is pinned to the patch version in the repo', () => {
  assert.deepEqual(unpinned(readdirSync(`${root}/patches`), repoManifests(root)), []);
});
