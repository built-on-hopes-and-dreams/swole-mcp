// A fake of the native keypad field (modules/keypad-field) for render tests. It behaves like the
// Android side where JavaScript can see it: one focused field; moving focus sends the old field's
// blur, then the new field's focus; focus selects all; keys edit the focused field at its
// selection; locking or disabling the focused field blurs it; a removed field sends nothing.
// The key rules themselves are tested on the JVM (KeyRulesTest.java); here digits and back only.
import { createElement, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';

interface Props {
  label: string;
  value: string;
  locked: boolean;
  disabled: boolean;
  onChangeText: (e: { nativeEvent: { text: string } }) => void;
  onFocusChange: (e: { nativeEvent: { focused: boolean } }) => void;
  [prop: string]: unknown;
}
interface Fake {
  props: Props;
  text: string;
  sel: [number, number];
}
let focused: Fake | null = null;
const byLabel = new Map<string, Fake>();

/** What a test can see and do natively, by field label. */
export const fake = {
  text: (label: string) => byLabel.get(label)!.text,
  focused: () => (focused ? focused.props.label : null),
  /** A tap on the field: Android focuses it (a tap on the focused field only moves the caret). */
  tap: (label: string) => focus(byLabel.get(label)!),
  select: (label: string, start: number, end: number) => {
    byLabel.get(label)!.sel = [start, end];
  },
};

const emitFocus = (f: Fake, v: boolean) => f.props.onFocusChange({ nativeEvent: { focused: v } });
function focus(f: Fake) {
  if (focused === f || f.props.locked || f.props.disabled) return focused === f;
  const prev = focused;
  focused = f;
  if (prev) emitFocus(prev, false);
  f.sel = [0, f.text.length];
  emitFocus(f, true);
  return true;
}
function blur(f: Fake) {
  if (focused !== f) return;
  focused = null;
  emitFocus(f, false);
}

export const KeypadFieldModule = {
  press(key: string) {
    const f = focused;
    if (!f) return;
    const [s, e] = f.sel;
    let text = f.text;
    let caret = s;
    if (key === 'back') {
      if (s !== e) text = text.slice(0, s) + text.slice(e);
      else if (s > 0) [text, caret] = [text.slice(0, s - 1) + text.slice(e), s - 1];
    } else if (/^\d$/.test(key)) [text, caret] = [text.slice(0, s) + key + text.slice(e), s + 1];
    else return;
    f.sel = [caret, caret];
    if (text === f.text) return;
    f.text = text;
    f.props.onChangeText({ nativeEvent: { text } });
  },
  blurFocused() {
    if (focused) blur(focused);
  },
  tapAt() {},
};

type Handle = { focus(): Promise<boolean>; blur(): Promise<void> };

function AndroidField({ ref, ...props }: Props & { ref?: Ref<Handle> }) {
  const f = useRef<Fake | null>(null);
  f.current ??= { props, text: props.value, sel: [0, 0] };
  const me: Fake = f.current;
  me.props = props;
  byLabel.set(props.label, me);
  if (focused !== me) me.text = props.value; // the saved value shows while not focused
  useLayoutEffect(() => {
    if ((props.locked || props.disabled) && focused === me) blur(me);
  }, [props.locked, props.disabled, me]);
  useLayoutEffect(
    () => () => {
      if (focused === me) focused = null;
    },
    [me],
  );
  useImperativeHandle(ref, () => ({ focus: async () => focus(me), blur: async () => blur(me) }), [me]);
  return createElement('KeypadField', props);
}

/** The native field as the app imports it: Android's, or null as on iOS (the system keyboard) after `systemKeyboard(true)`. */
export let KeypadFieldView: typeof AndroidField | null = AndroidField;
export function systemKeyboard(on: boolean): void {
  KeypadFieldView = on ? null : AndroidField;
}
