/// <reference types="node" />
// Real NumberCell components rendered in Node (native modules stubbed: test/stubs). Counts React
// renders per key press and replays the sequence that broke on the emulator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Profiler, useState, type ReactNode } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { NumberCell } from './NumberCell';
import { PAD_SETTLE_MS, keypad } from './keypad/controller';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROWS = 6; // 6 sets × 2 columns (kg, reps) = 12 fields on screen
const renders = new Map<string, number>();
let screenRenders = 0;
const typed: string[] = [];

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
        gone[r + 1] ? null : (['kg', 'reps'] as const).map((col, c) => {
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
                onCommit={(v) => setSaved((s) => ({ ...s, [id]: v }))}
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
  let r!: ReactTestRenderer;
  act(() => {
    r = create(<Screen />);
  });
  const input = (label: string) => r.root.find((n) => (n.type as unknown) === 'TextInput' && n.props.accessibilityLabel === label);
  const cell = (label: string) => {
    let n: ReactTestInstance | null = input(label);
    while (n && (n.type as unknown) !== 'Pressable') n = n.parent;
    return n!;
  };
  const tap = (label: string) => act(() => cell(label).props.onPress());
  const key = (...ks: Parameters<typeof keypad.press>[0][]) => ks.forEach((k) => act(() => keypad.press(k)));
  const value = (label: string) => input(label).props.value as string;
  const counts = () => {
    const c: Record<string, number> = {};
    for (const [k, n] of renders) if (n) c[k] = n;
    renders.clear();
    return c;
  };
  return { r, input, tap, key, value, counts, screen: () => screenRenders };
}

const settle = () => new Promise((res) => setTimeout(res, PAD_SETTLE_MS + 20));
const pad = () => keypad.pad();

test("the emulator sequence: tap A, 5 0, tap B, 6 lands in B and B is the highlighted one", () => {
  const s = mount();
  s.tap('kg1');
  s.key('5', '0');
  s.tap('reps1');
  s.key('6');
  assert.equal(s.value('kg1'), '50');
  assert.equal(s.value('reps1'), '6');
  assert.equal(s.input('reps1').props.style.borderColor, '#f60'); // highlighted
  assert.equal(s.input('kg1').props.style.borderColor, 'transparent');
  act(() => s.r.unmount());
});

test('rapid typing across fields: every key lands where it was aimed', () => {
  const s = mount();
  s.tap('kg2');
  s.key('1', '0', '2', 'extra', '5');
  s.tap('reps2');
  s.key('8');
  s.tap('kg3');
  s.key('6', '0');
  assert.deepEqual([s.value('kg2'), s.value('reps2'), s.value('kg3')], ['102.5', '8', '60']);
  act(() => s.r.unmount());
});

test('render counts: a key renders one cell, never the screen', () => {
  const s = mount();
  s.tap('kg1');
  s.counts();
  const before = s.screen();
  s.key('5');
  assert.deepEqual(s.counts(), { kg1: 1 });
  s.key('0');
  assert.deepEqual(s.counts(), { kg1: 1 });
  assert.equal(s.screen(), before); // keystrokes go to the buffer: no screen render
  assert.deepEqual(typed, ['kg1=5', 'kg1=50']);
  act(() => s.r.unmount());
});

test('render counts: moving to another field renders only those two cells, not the screen', () => {
  const s = mount();
  s.tap('kg1');
  s.key('5');
  s.counts();
  s.tap('reps4');
  assert.deepEqual(s.counts(), { kg1: 1, reps4: 1 });
  // Moving between fields saves nothing yet (the buffer holds it): the screen doesn't render.
  const before = s.screen();
  s.key('3');
  assert.equal(s.screen(), before);
  act(() => s.r.unmount());
});

test('closing the pad saves what was typed, once', () => {
  const s = mount();
  s.tap('kg1');
  s.key('7', '5');
  const before = s.screen();
  act(() => keypad.deactivate(keypad.active()!));
  assert.equal(s.screen(), before + 1);
  assert.equal(s.value('kg1'), '75');
  act(() => s.r.unmount());
});

// ── ADR 0015: every way into and out of a field, on the real cells ──

test('tap A, tap B, tap A in the same row: the row stays lit and A takes the keys', () => {
  const s = mount();
  s.tap('kg2');
  assert.deepEqual([pad().group, pad().field !== null], ['set2', true]);
  s.tap('reps2');
  assert.equal(pad().group, 'set2');
  s.tap('kg2');
  assert.equal(pad().group, 'set2');
  assert.equal(pad().open, true);
  s.key('7');
  assert.equal(s.value('kg2'), '7');
  assert.equal(s.input('kg2').props.style.borderColor, '#f60');
  assert.equal(s.input('reps2').props.style.borderColor, 'transparent');
  act(() => s.r.unmount());
});

test('switching rows in every order of three taps: the spotlight is always the active row', () => {
  const s = mount();
  const ids = ['kg1', 'reps1', 'kg3'];
  for (const a of ids)
    for (const b of ids)
      for (const c of ids) {
        for (const id of [a, b, c]) {
          s.tap(id);
          assert.equal(keypad.active() !== null, true);
          assert.equal(pad().group, `set${id.slice(-1)}`, `after ${a},${b},${c}`);
          assert.equal(s.input(id).props.pointerEvents, 'auto');
        }
      }
  act(() => s.r.unmount());
});

test('Done after typing: value saved, pad and spotlight closed', async () => {
  const s = mount();
  s.tap('reps3');
  s.key('1', '2');
  act(() => keypad.close());
  await settle();
  assert.equal(s.value('reps3'), '12');
  assert.deepEqual([pad().open, pad().group], [false, null]);
  assert.equal(s.input('reps3').props.pointerEvents, 'none');
  act(() => s.r.unmount());
});

test('ticking the set being typed in: typed value saved, pad closes', async () => {
  const s = mount();
  s.tap('kg4');
  s.key('9', '0');
  act(() => control.lock!(4, true));
  await settle();
  assert.equal(keypad.active(), null);
  assert.equal(pad().open, false);
  assert.equal(s.value('kg4'), '90');
  act(() => s.r.unmount());
});

test('deleting the row being typed in: saved once, pad closes, keys go nowhere', async () => {
  const s = mount();
  s.tap('reps5');
  s.key('3');
  act(() => control.remove!(5));
  s.key('4');
  await settle();
  assert.equal(keypad.active(), null);
  assert.equal(pad().open, false);
  assert.ok(!typed.includes('reps5=34'));
  act(() => s.r.unmount());
});

test('collapsing the card of the active field closes it', async () => {
  const s = mount();
  s.tap('kg6');
  act(() => control.hide!(true));
  await settle();
  assert.equal(keypad.active(), null);
  assert.equal(pad().open, false);
  act(() => control.hide!(false));
  act(() => s.r.unmount());
});

test('leaving the screen with a field open (workout finished): pad closes', async () => {
  const s = mount();
  s.tap('kg1');
  s.key('5');
  act(() => s.r.unmount());
  await settle();
  assert.deepEqual([keypad.active(), pad().open, pad().group], [null, false, null]);
});

test('select part of the value and type over it', async () => {
  const s = mount();
  s.tap('kg1');
  s.key('1', '0', '2', 'extra', '5');
  act(() => keypad.close());
  s.tap('kg1'); // select-all again; now pick "102" by hand once things settle
  const sel = s.input('kg1').props.onSelectionChange as (e: unknown) => void;
  await new Promise((res) => setTimeout(res, 300)); // past the window for stale native reports
  act(() => sel({ nativeEvent: { selection: { start: 0, end: 3 } } }));
  s.key('9', '0');
  assert.equal(s.value('kg1'), '90.5');
  act(() => s.r.unmount());
});
