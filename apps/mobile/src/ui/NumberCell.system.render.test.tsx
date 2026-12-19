/// <reference types="node" />
// NumberCell on the system keyboard (no native keypad field, as on iOS): a value that lands while
// the field is focused (typing is sent after a pause) must not remount the field, which would take
// its focus and keyboard away; once it is left, the field shows what was saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useState } from 'react';
import { act, create } from 'react-test-renderer';
import { textInputs } from '../../test/stubs/react-native';
import { NumberCell } from './NumberCell';
import { systemKeyboard } from '../../test/stubs/keypad-field';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const control: { save?: (v: number | null) => void } = {};
function Cell() {
  const [si, setSi] = useState<number | null>(80);
  control.save = setSi;
  // Keystrokes go to a buffer (the workout's typing buffer renders nothing); a blur commits.
  return <NumberCell si={si ?? undefined} unit="kg" locked={false} label="kg1" onType={() => {}} onCommit={(v) => setSi(v)} />;
}

const mounts = () => textInputs.mounts;

test('a value saved while typing keeps the field (focus and keyboard); leaving it shows the saved value', () => {
  systemKeyboard(true);
  try {
    let r!: ReturnType<typeof create>;
    act(() => {
      r = create(<Cell />);
    });
    const field = () => r.root.find((n) => (n.type as unknown) === 'TextInput' && n.props.accessibilityLabel === 'kg1');
    const start = mounts();
    act(() => field().props.onFocus());
    act(() => field().props.onChangeText('82.5'));
    // The pause passes: the typed value is saved and comes back as the cell's value.
    act(() => control.save!(82.5));
    assert.equal(mounts(), start, 'not remounted while focused');
    act(() => field().props.onChangeText('85'));
    act(() => field().props.onBlur());
    assert.equal(field().props.defaultValue, '85', 'the typed value was committed and shows');
    act(() => field().props.onFocus());
    act(() => control.save!(87.5));
    act(() => field().props.onBlur());
    assert.equal(field().props.defaultValue, '87.5', 'nothing typed: leaving shows what was saved meanwhile');
    // Saved elsewhere while not focused: the field shows it.
    act(() => control.save!(90));
    assert.equal(field().props.defaultValue, '90');
    act(() => r.unmount());
  } finally {
    systemKeyboard(false);
  }
});
