import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TABS, isTabPath, tabsToRender } from './tabs';

test('five tabs in the agreed order with Dashboard raised in the middle', () => {
  assert.deepEqual(TABS.map((t) => t.label), ['Network', 'Lifestyle', 'Dashboard', 'Progress', 'Library']);
  assert.deepEqual(TABS.filter((t) => 'raised' in t && t.raised).map((t) => t.href), ['/']);
});

test('only the tab screens count as tab paths', () => {
  assert.ok(isTabPath('/'));
  assert.ok(isTabPath('/library'));
  assert.ok(!isTabPath('/workout/start'));
  assert.ok(!isTabPath('/profile'));
});

test('the pager draws the open tab and its neighbours', () => {
  assert.deepEqual(tabsToRender(0, 5), [0, 1]);
  assert.deepEqual(tabsToRender(2, 5), [1, 2, 3]);
  assert.deepEqual(tabsToRender(4, 5), [3, 4]);
});
