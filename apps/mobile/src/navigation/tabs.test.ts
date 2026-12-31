import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TABS, isTabPath, tabLabel } from './tabs';

test('five tabs in the agreed order ', () => {
  assert.deepEqual(TABS.map((t) => t.label), ['Network', 'Lifestyle', 'Dashboard', 'Progress', 'Library']);
});

test('only the tab screens count as tab paths', () => {
  assert.ok(isTabPath('/'));
  assert.ok(isTabPath('/library'));
  assert.ok(!isTabPath('/workout/start'));
  assert.ok(!isTabPath('/profile'));
});

test('a tab is named as its button names it', () => {
  assert.equal(tabLabel('index'), 'Dashboard');
  assert.equal(tabLabel('library'), 'Library');
});
