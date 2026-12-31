// Which sideways swipes there are, and that none takes an up or down drag from the page (ADR 0064, 0066;
// app build 9, Dec 23: Library didn't scroll when the drag started on a card). Touches can't be tried in
// Node, so this reads the source: who claims sideways drags, and that each gives way to an upright one.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const SRC = join(import.meta.dirname, '../src');
const read = (f) => readFileSync(join(SRC, f), 'utf8');
const files = readdirSync(SRC, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'));

test('the tabs are opened by their buttons alone', () => {
  // The library's bottom tabs have no pager, whose late reports put the tab before back (ADR 0114).
  assert.match(read('app/(app)/(main)/(tabs)/_layout.tsx'), /from 'expo-router\/js-tabs'/);
  assert.deepEqual(files.filter((f) => /PagerView|pagingEnabled|NestedSwipe|js-top-tabs/.test(read(f))), []);
});

test('every sideways pan gives way to an upright drag, or only starts after a hold', () => {
  const pans = files.flatMap((f) => [...read(f).matchAll(/usePanGesture\(\{([\s\S]*?)\n {2}\}\);/g)].map((m) => ({ f, config: m[1] })));
  // `compare` has its own full-screen picture and slider, with nothing to scroll under them.
  const own = ['app/(app)/(main)/body/compare.tsx'];
  for (const { f, config } of pans) if (!own.includes(f)) assert.match(config, /failOffsetY|activateAfterLongPress|activeOffsetY/, f);
  assert.ok(pans.length >= 5);
});

test('a box with its own swipe claims it before the pages around it do', () => {
  const inner = Number(read('features/workout/MuscleSummary.tsx').match(/activeOffsetX: \[-(\d+)/)[1]);
  const outer = Number(read('ui/pages/SwipePages.tsx').match(/const SIDEWAYS = (\d+)/)[1]);
  assert.ok(inner < outer);
  // The 3D body turns under the finger before the box it is in turns its page (ADR 0067).
  const body = read('features/muscles/MuscleBody.tsx');
  assert.ok(Number(body.match(/const SIDEWAYS = (\d+)/)[1]) < inner);
  assert.match(body, /activeOffsetX: \[-SIDEWAYS, SIDEWAYS\],\n\s+failOffsetY/);
});

test('a swipe is measured from where the finger came down, so one that arrives as a single move still turns the page', () => {
  for (const f of ['features/workout/MuscleSummary.tsx', 'ui/pages/SwipePages.tsx']) {
    assert.match(read(f), /onBegin: \(e\) => \{\s+'worklet';\s+down\.value = e\.absoluteX;/, f);
    assert.match(read(f), /settledPage\(\{[^}]*dragged: e\.absoluteX - down\.value/, f);
  }
});
