/// <reference types="node" />
// Real NumberCell components rendered in Node (native modules stubbed: test/stubs). Counts React
// renders per key press and replays the sequence that broke on the emulator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Profiler, useState, type ReactNode } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { NumberCell } from './NumberCell';
import { keypad } from './keypad/controller';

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

/** A stand-in for the workout screen: saved values in state, keystrokes to a buffer (no render). */
function Screen() {
  screenRenders++;
  const [saved, setSaved] = useState<Record<string, number | null>>({});
  return (
    <>
      {Array.from({ length: ROWS }, (_, r) =>
        (['kg', 'reps'] as const).map((col, c) => {
          const id = `${col}${r + 1}`;
          return (
            <Count key={id} id={id}>
              <NumberCell
                si={saved[id] ?? undefined}
                unit={col === 'kg' ? 'kg' : null}
                locked={false}
                label={id}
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
