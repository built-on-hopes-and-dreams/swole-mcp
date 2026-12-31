/// <reference types="node" />
// The tabs' pill (ADR 0106): what's lit is the tab the navigator says is open and nothing else, five equal buttons, and a tap on the open
// one goes to the top of its page.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { TABS } from '../../navigation/tabs';
import { hasTop, pageAt as page, pillAway, pillRests, showPill, tabOpened, tooShort } from './pill';
import { nameSize, Pill } from './TabPill';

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
  assert.deepEqual([pillAway.value, pillRests.getState().away], [1, true], 'and React is told where it rests');
  tabOpened('index');
  await soon();
  assert.deepEqual([pillAway.value, pillRests.getState().away], [0, false]);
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

test('all five names fit their buttons at any text size, in one size', async (t) => {
  const { buttons } = await pill(t, 2);
  const sizes = (width: number, fontScale: number) => nameSize(12, fontScale, width / 5);
  // 360 dp wide the names stand at their own size, and grow no further than "Dashboard" has room for.
  assert.equal(sizes(328, 1), 12);
  for (const width of [288, 328, 380]) for (const scale of [1, 1.3, 2]) assert.ok(sizes(width, scale) * 4.84 <= width / 5, `${width} dp, text ×${scale}`);
  assert.equal(new Set(buttons().map((b) => JSON.stringify(b.findAllByProps({ numberOfLines: 1 })[0]!.props.style.fontSize))).size, 1);
});
