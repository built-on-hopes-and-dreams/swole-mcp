/// <reference types="node" />
// The tabs' pill (ADR 0106): what's lit is the tab the navigator says is open and nothing else, five equal buttons, and a tap on the open
// one goes to the top of its page.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { TABS } from '../../navigation/tabs';
import { hasTop, pageAt as page, pillAway, showPill, tabOpened, tooShort, wayDown } from './pill';
import { Pill } from './TabPill';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const routes = TABS.map((x) => ({ key: `${x.name}-1`, name: x.name }));
const over = { current: null };
/** The pill with one tab open, while the pages' own sliding stands at another place. */
async function pill(t: TestContext, index: number, position = index) {
  const asked: string[] = [];
  const part = (at: number, place: number) =>
    // What the navigator also hands its bar, which the light must not follow: on a phone it can be a place of long ago.
    ({ over, badges: { network: 2 }, state: { index: at, routes }, emitter: { emit: () => ({ defaultPrevented: false }) }, jumpTo: (k: string) => asked.push(k), position: { value: place } }) as unknown as Parameters<typeof Pill>[0];
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<Pill {...part(index, position)} />)));
  await act(async () => r.root.findByProps({ accessibilityRole: 'tablist' }).props.onLayout({ nativeEvent: { layout: { width: 500 } } }));
  t.after(() => act(async () => r.unmount()));
  const buttons = () => r.root.findAll((n) => (n.type as unknown) === 'Pressable');
  const open = async (at: number) => act(async () => r.update(<Pill {...part(at, position)} />));
  return { r, asked, buttons, open };
}
const lit = (b: { props: Record<string, unknown> }[]) => b.filter((x) => (x.props.accessibilityState as { selected: boolean }).selected).map((x) => x.props.accessibilityLabel);

test('the lit tab is the open one, wherever the pages last slid', async (t) => {
  const { buttons, open } = await pill(t, 2, 4);
  assert.deepEqual(lit(buttons()), ['Dashboard']);
  await act(async () => (buttons()[2]!.props.onPress as () => void)());
  assert.deepEqual(lit(buttons()), ['Dashboard']);
  for (const [i, x] of TABS.entries()) {
    await open(i);
    assert.deepEqual(lit(buttons()).map((l) => String(l).split(',')[0]), [x.label]);
  }
});

test('five buttons of one size, with a waiting count said and shown', async (t) => {
  const { buttons, r } = await pill(t, 2);
  assert.deepEqual(buttons().map((b) => b.props.accessibilityLabel), ['Network, 2 new', 'Lifestyle', 'Dashboard', 'Progress', 'Library']);
  const looks = buttons().map((b) => JSON.stringify(b.props.style({ pressed: false })));
  assert.equal(new Set(looks).size, 1);
  assert.equal(r.root.findByProps({ accessibilityRole: 'tablist' }).findAll((n) => typeof n.type === 'string' && n.children.includes('2')).length > 0, true);
});

test('a tap opens a tab; on the open one it goes to the top of its page and nothing else', async (t) => {
  const { buttons, asked } = await pill(t, 2);
  let tops = 0;
  t.after(hasTop('index', () => tops++));
  await act(async () => (buttons()[2]!.props.onPress as () => void)());
  assert.deepEqual([tops, asked], [1, []]);
  await act(async () => (buttons()[4]!.props.onPress as () => void)());
  assert.deepEqual([tops, asked], [1, ['library-1']]);
});

const soon = () => new Promise((r) => setTimeout(r));
const pageAt = (y: number, end: number) => page('library', y, end);
test('only the open tab’s page moves it, however long another one goes on scrolling', async () => {
  tabOpened('library');
  await soon();
  for (let y = 0; y < 400; y += 5) pageAt(y, 2000);
  await soon();
  assert.equal(pillAway.value, 1);
  tabOpened('index');
  await soon();
  assert.equal(pillAway.value, 0);
  for (let y = 400; y < 900; y += 5) pageAt(y, 2000);
  assert.equal(pillAway.value, 0, 'the page left behind');
  for (let y = 0; y < 100; y += 5) page('index', y, 2000);
  assert.equal(pillAway.value, 1);
  tooShort('library');
  await soon();
  assert.equal(pillAway.value, 1);
  tooShort('index');
  await soon();
  assert.equal(pillAway.value, 0);
  tabOpened('library');
  await soon();
});

test('gone with the page, back when asked, and only a new way down sends it away again', async () => {
  for (let y = 0; y < 400; y += 5) pageAt(y, 2000);
  assert.equal(pillAway.value, 1);
  showPill();
  await new Promise((r) => setTimeout(r));
  assert.equal(pillAway.value, 0);
  pageAt(398, 2000);
  pageAt(402, 2000);
  assert.equal(pillAway.value, 0);
  for (let y = 402; y < 460; y += 5) pageAt(y, 2000);
  assert.equal(pillAway.value, 1);
  pageAt(0, 2000);
  assert.equal(pillAway.value, 0);
});

test('a slide starts and ends in the layout tree, where taps and later drawings find it', () => {
  const at = (away: number) => {
    pillAway.value = away;
    return wayDown(100);
  };
  assert.deepEqual([at(0), at(0.5), at(1)].map((x) => [x.transform[0]!.translateY, x.zIndex]), [[0, 0], [50, 1], [100, 0]]);
  pillAway.value = 0;
});
