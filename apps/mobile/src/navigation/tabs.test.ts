import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TABS, besideOpenTab, isTabPath, tabBeside, tabLabel } from './tabs';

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

test('the tabs beside the open one are the ones a swipe can bring into view', () => {
  assert.deepEqual(TABS.filter((t) => besideOpenTab('/', t.name)).map((t) => t.name), ['lifestyle', 'index', 'progress']);
  assert.deepEqual(TABS.filter((t) => besideOpenTab('/network', t.name)).map((t) => t.name), ['network', 'lifestyle']);
  assert.ok(!TABS.some((t) => besideOpenTab('/profile', t.name)));
});

test('a tab is named as its button names it', () => {
  assert.equal(tabLabel('index'), 'Dashboard');
  assert.equal(tabLabel('library'), 'Library');
});

test('the tab beside the open one, either way, stopping at the ends', () => {
  assert.equal(tabBeside('library', -1)?.name, 'progress');
  assert.equal(tabBeside('library', 1), null);
  assert.equal(tabBeside('network', -1), null);
  assert.equal(tabBeside('index', 1)?.name, 'progress');
});
