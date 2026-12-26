/// <reference types="node" />
// Real NumberCell components rendered in Node, with the native keypad field faked as Android
// behaves (test/stubs/keypad-field.tsx). Checks the JavaScript side of ADR 0016: what is saved and
// when, what the pad and spotlight show, and that typing renders nothing. How fast the field
// highlights is native drawing and can't be measured here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Profiler, useState, type ReactNode } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { NumberCell } from './NumberCell';
import { PAD_SETTLE_MS } from './keypad/fields';
import { keypad } from './keypad/keypadState';
import { fake } from '../../test/stubs/keypad-field';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROWS = 6; // 6 sets × 2 columns (kg, reps) = 12 fields on screen
const renders = new Map<string, number>();
let screenRenders = 0;
const typed: string[] = [];
const commits: string[] = [];

function Count({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Profiler id={id} onRender={() => renders.set(id, (renders.get(id) ?? 0) + 1)}>
      {children}
    </Profiler>
  );
}

/** Lets a test tick a set, collapse the list or delete a row, as the real screen would. */
const control: {
  lock?: (row: number, locked: boolean) => void;
  hide?: (hidden: boolean) => void;
  remove?: (row: number) => void;
} = {};

/** A stand-in for the workout screen: saved values in state, keystrokes to a buffer (no render). */
function Screen() {
  screenRenders++;
  const [saved, setSaved] = useState<Record<string, number | null>>({});
  const [locked, setLocked] = useState<Record<number, boolean>>({});
  const [hidden, setHidden] = useState(false);
  const [gone, setGone] = useState<Record<number, boolean>>({});
  control.lock = (row, v) => setLocked((l) => ({ ...l, [row]: v }));
  control.hide = setHidden;
  control.remove = (row) => setGone((g) => ({ ...g, [row]: true }));
  return (
    <>
      {Array.from({ length: ROWS }, (_, r) =>
        gone[r + 1]
          ? null
          : (['kg', 'reps'] as const).map((col, c) => {
              const id = `${col}${r + 1}`;
              return (
                <Count key={id} id={id}>
                  <NumberCell
                    si={saved[id] ?? undefined}
                    unit={col === 'kg' ? 'kg' : null}
                    locked={!!locked[r + 1]}
                    hidden={hidden}
                    label={id}
                    group={`set${r + 1}`}
                    order={r * 10 + c}
                    onType={(v) => typed.push(`${id}=${v}`)}
                    onCommit={(v) => {
                      commits.push(`${id}=${v}`);
                      setSaved((s) => ({ ...s, [id]: v }));
                    }}
                  />
                </Count>
              );
            }),
      )}
    </>
  );
}

function mount() {
  renders.clear();
  screenRenders = 0;
  typed.length = 0;
  commits.length = 0;
  let r!: ReactTestRenderer;
  act(() => {
    r = create(<Screen />);
  });
  const field = (label: string) => r.root.find((n) => (n.type as unknown) === 'KeypadField' && n.props.label === label);
  const tap = (label: string) => act(() => void fake.tap(label));
  const key = (...ks: Parameters<typeof keypad.press>[0][]) => ks.forEach((k) => act(() => keypad.press(k)));
  const counts = () => {
    const c: Record<string, number> = {};
    for (const [k, n] of renders) if (n) c[k] = n;
    renders.clear();
    return c;
  };
  return { r, field, tap, key, counts, screen: () => screenRenders };
}

const settle = () => act(() => new Promise<void>((res) => setTimeout(res, PAD_SETTLE_MS + 20)));
const pad = () => keypad.pad();

test('the emulator sequence: tap A, 5 0, tap B, 6 lands in B and the pad shows B', async () => {
  const s = mount();
  s.tap('kg1');
  s.key('5', '0');
  s.tap('reps1');
  s.key('6');
  assert.equal(fake.text('kg1'), '50');
  assert.equal(fake.text('reps1'), '6');
  assert.equal(fake.focused(), 'reps1');
  assert.equal(pad().label, 'reps1');
  assert.deepEqual(typed, ['kg1=5', 'kg1=50', 'reps1=6']);
  await settle();
  act(() => s.r.unmount());
});

test('render counts: keys and moving between fields render nothing', () => {
  const s = mount();
  s.counts();
  s.tap('kg2');
  s.key('1', '0', '0');
  s.tap('reps2');
  s.key('8');
  assert.deepEqual(s.counts(), {});
  assert.equal(s.screen(), 1);
  act(() => s.r.unmount());
});

test('closing the pad saves every field typed in, once, then shows the saved values', async () => {
  const s = mount();
  s.tap('kg3');
  s.key('6', '0');
  s.tap('reps3');
  s.key('1', '2');
  assert.deepEqual(commits, []); // moving between fields saves nothing yet
  act(() => keypad.close());
  await settle();
  assert.deepEqual(commits, ['kg3=60', 'reps3=12']);
  assert.equal(s.field('kg3').props.value, '60');
  assert.equal(pad().open, false);
  act(() => s.r.unmount());
});

test('tap A, tap B, tap A in the same row: the row stays lit and A takes the keys', async () => {
  const s = mount();
  const groups: (string | null)[] = [];
  const off = keypad.subscribePad(() => groups.push(pad().group));
  s.tap('kg4');
  s.tap('reps4');
  s.tap('kg4');
  await settle();
  s.key('7');
  off();
  assert.ok(groups.every((g) => g === 'set4'), String(groups));
  assert.equal(fake.text('kg4'), '7');
  act(() => keypad.close());
  await settle();
  act(() => s.r.unmount());
});

test('switching rows: the spotlight is always the focused row', async () => {
  const s = mount();
  for (const [label, row] of [['kg1', 'set1'], ['reps5', 'set5'], ['kg2', 'set2']] as const) {
    s.tap(label);
    await settle();
    assert.equal(pad().group, row);
    assert.equal(pad().open, true);
  }
  act(() => keypad.close());
  await settle();
  act(() => s.r.unmount());
});

test('ticking the set being typed in: typed value saved, pad closes', async () => {
  const s = mount();
  s.tap('reps1');
  s.key('9');
  act(() => control.lock!(1, true));
  await settle();
  assert.deepEqual(commits, ['reps1=9']);
  assert.equal(fake.focused(), null);
  assert.equal(pad().open, false);
  act(() => s.r.unmount());
});

test('deleting the row being typed in: saved once, pad closes, keys go nowhere', async () => {
  const s = mount();
  s.tap('kg2');
  s.key('4');
  act(() => control.remove!(2));
  assert.deepEqual(commits, ['kg2=4']);
  s.key('5');
  await settle();
  assert.deepEqual(commits, ['kg2=4']);
  assert.equal(pad().open, false);
  act(() => s.r.unmount());
});

test('collapsing the card of the focused field saves it and closes the pad', async () => {
  const s = mount();
  s.tap('kg5');
  s.key('3');
  act(() => control.hide!(true));
  await settle();
  assert.deepEqual(commits, ['kg5=3']);
  assert.equal(pad().open, false);
  act(() => s.r.unmount());
});

test('leaving the screen with a field open (workout finished): saved, pad closes', async () => {
  const s = mount();
  s.tap('reps6');
  s.key('2');
  act(() => s.r.unmount());
  await settle();
  assert.deepEqual(commits, ['reps6=2']);
  assert.equal(pad().open, false);
});

test('Next and Previous follow the rows and skip done sets', async () => {
  const s = mount();
  act(() => control.lock!(2, true));
  s.tap('reps1');
  act(() => keypad.move(1));
  assert.equal(fake.focused(), 'kg3');
  act(() => keypad.move(-1));
  assert.equal(fake.focused(), 'reps1');
  act(() => keypad.close());
  await settle();
  act(() => s.r.unmount());
});

test('select part of the value and type over it', async () => {
  const s = mount();
  s.tap('kg6');
  s.key('1', '0', '5');
  fake.select('kg6', 1, 2);
  s.key('2');
  assert.equal(fake.text('kg6'), '125');
  act(() => keypad.close());
  await settle();
  assert.deepEqual(commits, ['kg6=125']);
  act(() => s.r.unmount());
});


test('a well in a set row is slim: a touch just beside it focuses it, except once the set is done', async () => {
  const well = (locked: boolean) => <NumberCell well si={80} unit="kg" locked={locked} label="well" onCommit={() => {}} />;
  let r!: ReactTestRenderer;
  act(() => {
    r = create(well(false));
  });
  const around = () => r.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.focusable === false);
  act(() => around()[0]!.props.onPress());
  assert.equal(fake.focused(), 'well');
  act(() => r.update(well(true)));
  assert.equal(around().length, 0);
  await settle();
  act(() => r.unmount());
});
