import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { appManifest, manifestPermissions, permissionProblems } from './android-permissions.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const perm = (name, remove = false) => ({ $: { 'android:name': name, ...(remove ? { 'tools:node': 'remove' } : {}) } });
const manifest = (...entries) => ({ manifest: { 'uses-permission': entries } });

test('reads what a manifest asks for and what it removes; a removed permission is not asked for', () => {
  const { asked, removed } = manifestPermissions(manifest(perm('android.permission.INTERNET'), perm('android.permission.CAMERA'), perm('android.permission.CAMERA', true)));
  assert.deepEqual([...asked], ['android.permission.INTERNET']);
  assert.deepEqual([...removed], ['android.permission.CAMERA']);
});

test('the template’s overlay permission left in, and a needed permission blocked by a plugin option, are both caught', () => {
  const found = permissionProblems(manifestPermissions(manifest(perm('android.permission.INTERNET'), perm('android.permission.SYSTEM_ALERT_WINDOW'), perm('android.permission.CAMERA', true))));
  assert.equal(found.length, 2);
  assert.match(found[0], /SYSTEM_ALERT_WINDOW must be blocked/);
  assert.match(found[1], /CAMERA is blocked/);
});

test('the app: the release manifest asks for no overlay, and the camera can be asked for', () => {
  const { asked, removed } = manifestPermissions(appManifest(root));
  assert.deepEqual(permissionProblems({ asked, removed }), []);
});
