import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stubFor } from './map.mjs';

const theme = (r) => stubFor(r)?.replaceAll('\\', '/').endsWith('/test/stubs/theme.tsx');

test('finds the stub for POSIX paths, Windows paths and file URLs', () => {
  assert.ok(theme('/repo/apps/mobile/src/theme/ThemeProvider.tsx'));
  assert.ok(theme('D:\\Coding\\SwoleMCP\\apps\\mobile\\src\\theme\\ThemeProvider.tsx'));
  assert.ok(theme('file:///D:/Coding/SwoleMCP/apps/mobile/src/theme/ThemeProvider.tsx'));
  assert.ok(stubFor('D:\\x\\apps\\mobile\\modules\\keypad-field\\index.ts'));
});

test('leaves everything else alone', () => {
  assert.equal(stubFor('D:\\x\\apps\\mobile\\src\\ui\\NumberCell.tsx'), undefined);
  assert.equal(stubFor('/x/node_modules/expo/build/index.js'), undefined);
});
