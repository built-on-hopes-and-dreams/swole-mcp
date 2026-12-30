/// <reference types="node" />
// The compact tiles and the locked value (ADR 0073): a menu's tile is an icon and a title alone; a tile that
// informs can't be pressed; something locked is text with a lock, never an input, and holding the lock says why.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { tooltip } from '../../test/stubs/tooltip';
import { LockedField } from './LockedField';
import { TileGrid } from './TileGrid';
import { CheckRow, ToggleRow } from './ToggleRow';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  t.after(() => act(async () => r.unmount()));
  return r;
};
const strings = (r: ReactTestRenderer) => r.root.findAll((n) => typeof n.type === 'string').flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'));
const buttons = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'Pressable');

test('a menu tile says its title and nothing else, and is a button named by it', async (t) => {
  const r = await render(t, <TileGrid tiles={[{ key: 'a', glyph: 'person', title: 'Account', onPress: () => {} }, { key: 'u', glyph: 'ruler', title: 'Units', onPress: () => {} }]} />);
  assert.deepEqual(strings(r), ['Account', 'Units']);
  assert.deepEqual(buttons(r).map((b) => [b.props.accessibilityRole, b.props.accessibilityLabel]), [['button', 'Account'], ['button', 'Units']]);
});

test('a tile that only informs has no press; one to choose from has', async (t) => {
  const fixed = await render(t, <TileGrid tiles={[{ key: 'l', glyph: 'dumbbell', title: 'Load', value: 'kg' }]} />);
  assert.deepEqual([strings(fixed), buttons(fixed).length], [['Load', 'kg'], 0]);
  const own = await render(t, <TileGrid tiles={[{ key: 'l', glyph: 'dumbbell', title: 'Load', value: 'kg', onPress: () => {}, picks: true }]} />);
  assert.equal(buttons(own)[0]!.props.accessibilityLabel, 'Load: kg');
});

test('a locked value is plain text: the reason shows only while its lock is held', async (t) => {
  const r = await render(t, <LockedField label="Username" value="@sam" why="It stays yours for good." />);
  assert.deepEqual(strings(r), ['Username', '@sam']);
  assert.equal(r.root.findAll((n) => (n.type as unknown) === 'TextInput').length, 0);
  const [lock] = buttons(r);
  assert.match(lock!.props.accessibilityLabel, /locked\. It stays yours/);
  await act(async () => lock!.props.onLongPress());
  assert.equal(tooltip.shown, 'It stays yours for good.');
  await act(async () => lock!.props.onPressOut());
  assert.equal(tooltip.shown, null);
});

test('a setting nobody can change shows its state and a lock, and nothing to press but the lock', async (t) => {
  const r = await render(t, <ToggleRow label="Working" checked locked="Always counts." onToggle={() => assert.fail('it is locked')} />);
  assert.deepEqual(strings(r), ['Working']);
  assert.equal(buttons(r).length, 1);
  assert.deepEqual(r.root.findAll((n) => (n.type as unknown) === 'View' && n.props.accessibilityRole === 'switch').map((n) => [n.props.accessibilityLabel, n.props.accessibilityState]), [['Working', { checked: true, disabled: true }]]);
});

test('on or off is a switch, a thing in a list a checkbox; each row is one control that says its state (ADR 0090)', async (t) => {
  let presses = 0;
  const press = () => void presses++;
  const setting = await render(t, <ToggleRow label="Photo lock" detail="On this phone." checked onToggle={press} />);
  assert.deepEqual(buttons(setting).map((b) => [b.props.accessibilityRole, b.props.accessibilityLabel, b.props.accessibilityState]), [['switch', 'Photo lock, On this phone.', { checked: true, disabled: false }]]);
  await act(async () => buttons(setting)[0]!.props.onPress());
  assert.equal(presses, 1);
  const listed = await render(t, <CheckRow label="Squat" checked={false} onToggle={press} />);
  assert.deepEqual([buttons(listed)[0]!.props.accessibilityRole, buttons(listed)[0]!.props.accessibilityState], ['checkbox', { checked: false, disabled: false }]);
  await act(async () => buttons(listed)[0]!.props.onPress());
  assert.equal(presses, 2);
});

test('a switch that waits still shows how it stands, and takes no press', async (t) => {
  const r = await render(t, <ToggleRow label="Sleep" checked={false} />);
  const [row] = buttons(r);
  assert.deepEqual([row!.props.accessibilityRole, row!.props.disabled, row!.props.accessibilityState], ['switch', true, { checked: false, disabled: true }]);
});
