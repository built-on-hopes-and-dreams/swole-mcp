/// <reference types="node" />
// The agent effects (ADR 0030) rendered in Node with animations faked (test/stubs/reanimated.tsx):
// which part carries "<agent> edited", when the top bar takes it, what is said to screen readers,
// and that a note being typed isn't replaced by a change from elsewhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useState, type ReactElement } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { AgentEdit } from '../data/agentEdits';
import { AgentEditScope, AgentEditTop, LiveMark } from './AgentEdit';
import { NoteField } from './NoteField';
import { motion } from '../../test/stubs/reanimated';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const announced = (AccessibilityInfo as unknown as { announced: string[] }).announced;

const edit = (paths: string[], key = 1, by = 'Claude'): AgentEdit => ({ by, paths, key });

/** Every text on screen, in order. */
const texts = (r: ReactTestRenderer) => {
  const out: string[] = [];
  const walk = (n: ReactTestInstance | string) => {
    if (typeof n === 'string') out.push(n);
    else n.children.forEach(walk);
  };
  walk(r.root);
  return out;
};
const control: { setShown?: (e: AgentEdit | null) => void; setItems?: (ids: string[]) => void; setEditing?: (e: string | null) => void } = {};

function Doc({ start = [] as string[], twice = false }) {
  const [shown, setShown] = useState<AgentEdit | null>(null);
  const [items, setItems] = useState<string[]>(start);
  const [editing, setEditing] = useState<string | null>(null);
  Object.assign(control, { setShown, setItems, setEditing });
  return (
    <AgentEditScope editing={editing} shown={shown} what="template">
      <LiveMark path="name">
        <Mark id="name" />
      </LiveMark>
      {items.map((id) => (
        <LiveMark key={id} path={`exercises/${id}`}>
          <Mark id={id} />
        </LiveMark>
      ))}
      {twice ? (
        <LiveMark path="note">
          <Mark id="note-a" />
        </LiveMark>
      ) : null}
      {twice ? (
        <LiveMark path="note">
          <Mark id="note-b" />
        </LiveMark>
      ) : null}
    </AgentEditScope>
  );
}
// A marked part's own content; it shows no text, so the only texts are the effects'.
const Mark = (_: { id: string }) => null;

function render(el: ReactElement) {
  let r!: ReactTestRenderer;
  act(() => {
    r = create(el);
  });
  return r;
}

test('the tag sits by the part the agent changed, and on a part added by the same change', () => {
  const r = render(<Doc start={['a']} />);
  act(() => control.setShown!(edit(['name'])));
  assert.deepEqual(texts(r).filter((x) => x.endsWith('edited')), ['Claude edited']);
  // An exercise added by the change: its row renders in the same update as the change.
  act(() => {
    control.setItems!(['a', 'b']);
    control.setShown!(edit(['exercises/b'], 2));
  });
  assert.deepEqual(texts(r).filter((x) => x.endsWith('edited')), ['Claude edited']);
  const top = r.root.findAll((n) => n.type === AgentEditTop);
  assert.equal(top.length, 1);
  assert.equal(texts({ root: top[0] } as unknown as ReactTestRenderer).length, 0, 'the top bar stays empty while a part shows the change');
});

test('two parts showing the same field: only the first carries the tag', () => {
  const r = render(<Doc twice />);
  act(() => control.setShown!(edit(['note'])));
  assert.equal(texts(r).filter((x) => x === 'Claude edited').length, 1);
});

test('a change no part shows goes in the top bar, neutral; editing takes the accent', () => {
  const r = render(<Doc />);
  act(() => control.setShown!(edit(['restSec'], 3)));
  assert.deepEqual(texts(r), ['Claude edited']);
  act(() => control.setEditing!('Claude'));
  assert.deepEqual(texts(r), ['Claude is editing']);
});

test('screen readers hear who is editing and who edited, once per change', () => {
  announced.length = 0;
  render(<Doc />);
  act(() => control.setEditing!('Claude'));
  act(() => control.setShown!(edit(['name'], 4)));
  act(() => control.setShown!(edit(['name'], 4)));
  assert.deepEqual(announced, ['Claude is editing this template', 'Claude edited this template']);
});

test('a note from elsewhere shows at once, but not over what the user is typing', () => {
  const commits: string[] = [];
  let setValue!: (v: string) => void;
  function Note() {
    const [value, set] = useState('old');
    setValue = set;
    return <NoteField value={value} onType={() => {}} onCommit={(v) => commits.push(v)} placeholder="" />;
  }
  const r = render(<Note />);
  const field = () => r.root.find((n) => (n.type as unknown) === 'TextInput');
  act(() => setValue('from Claude'));
  assert.equal(field().props.value, 'from Claude');
  act(() => field().props.onChangeText('mine'));
  act(() => setValue('from Claude again'));
  assert.equal(field().props.value, 'mine', 'typing is kept');
  act(() => r.unmount());
  assert.deepEqual(commits, ['mine'], 'and saved when the field closes');
});

test('after saving text with spaces at the end, a note from elsewhere still shows', () => {
  let setValue!: (v: string) => void;
  function Note() {
    const [value, set] = useState('');
    setValue = set;
    return <NoteField value={value} onType={() => {}} onCommit={(v) => set(v)} placeholder="" />;
  }
  const r = render(<Note />);
  const field = () => r.root.find((n) => (n.type as unknown) === 'TextInput');
  act(() => field().props.onChangeText('x '));
  act(() => field().props.onBlur());
  act(() => setValue('from Claude'));
  assert.equal(field().props.value, 'from Claude');
});

test('with reduced motion the editing line stands still; otherwise a part sweeps along it', () => {
  const sweeping = (r: ReactTestRenderer) => {
    const line = r.root.find((n) => (n.type as unknown) === 'View' && (n.props.style as { height?: number } | undefined)?.height === 2);
    return line.findAll((n) => (n.type as unknown) === 'Animated.View').length;
  };
  for (const reduce of [false, true]) {
    motion.reduce = reduce;
    const r = render(<Doc />);
    act(() => control.setEditing!('Claude'));
    assert.equal(sweeping(r), reduce ? 0 : 1, reduce ? 'still' : 'moving');
    act(() => r.unmount());
  }
  motion.reduce = false;
});
