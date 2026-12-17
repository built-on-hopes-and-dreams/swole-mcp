/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The native window shows wherever the app paints nothing (launch, a screen fade, an empty frame).
// It must be the bundled theme's canvas, or those moments flash another colour (white by default).
const appJson = JSON.parse(readFileSync(join(import.meta.dirname, '../../app.json'), 'utf8')).expo;
const canvas = /canvas:\s*'(#[0-9A-Fa-f]{6})'/.exec(readFileSync(join(import.meta.dirname, '../../../../packages/shared/src/volt.ts'), 'utf8'))?.[1];

test('root view background is the bundled canvas', () => {
  assert.ok(canvas);
  assert.equal(appJson.backgroundColor, canvas);
});

test('splash background is the bundled canvas', () => {
  const splash = appJson.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-splash-screen');
  assert.equal(splash?.[1]?.backgroundColor, canvas);
});
