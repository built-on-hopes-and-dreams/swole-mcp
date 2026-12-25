// The phone starts the app's JS with no screen for the background task. expo-router loads the routes only when it
// renders, so a task defined under src/app is never there for that start (Dec 25: every run after the app was
// closed hung). The entry file defines it, before the router.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

test('the app starts at an entry file that defines the background task before the router', () => {
  const { main } = JSON.parse(readFileSync(at('package.json'), 'utf8'));
  assert.notEqual(main, 'expo-router/entry', 'that entry loads nothing of ours until something renders');
  const imports = [...readFileSync(at(main), 'utf8').matchAll(/^import '([^']+)';$/gm)].map((m) => m[1]);
  assert.ok(imports.includes('./src/features/background/task'));
  assert.ok(imports.includes('./src/features/notifications/signOut'), 'a sign-in can end in that run too');
  assert.equal(imports.at(-1), 'expo-router/entry');
});
