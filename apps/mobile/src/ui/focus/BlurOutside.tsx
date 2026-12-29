import { useEffect, useRef, type ReactNode } from 'react';
import { TextInput, View, type GestureResponderEvent } from 'react-native';
import { KeyboardEvents } from 'react-native-keyboard-controller';

import { keypad } from '../keypad/keypadState';

const TAP_SLOP = 10;

/** A touch inside the app's own keypad is not "outside": the field keeps focus. Call from onTouchStart. */
let claimed = false;
export const claimTouch = () => {
  claimed = true;
};

/**
 * App-wide: leaving a field must be easy. A tap anywhere outside the field ends it (a tap, not a
 * scroll or swipe; a tap on another field just moves to it). Touches on the app's keypad
 * (ui/keypad) don't count as outside.
 *
 * - App keypad fields (native, ADR 0016): the tap goes to the native side (`keypad.tapAt`), which
 *   checks on the main thread, after Android has handled the tap, whether it landed on a keypad
 *   field. So a tap on another field (which Android has just focused) keeps the pad up.
 * - System-keyboard fields (notes, title): the focused input blurs. Also when the keyboard closes
 *   any other way (Android back), so a field is never "focused" with no keyboard.
 *
 * Uses bubbling touch events (onTouchStart/End), which every ancestor receives without becoming the
 * responder, so buttons, gestures and scrolls underneath work exactly as before.
 */
export function BlurOutside({ children }: { children: ReactNode }) {
  const start = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    // Only for system-keyboard fields: a keypad field has no system keyboard to hide.
    const sub = KeyboardEvents.addListener('keyboardDidHide', () => {
      if (keypad.active() === null) TextInput.State.currentlyFocusedInput()?.blur();
    });
    return () => sub.remove();
  }, []);

  const onTouchStart = (e: GestureResponderEvent) => {
    const { pageX: x, pageY: y } = e.nativeEvent;
    if (claimed) {
      claimed = false; // the keypad's own onTouchStart ran first (bubbling)
      start.current = null;
      return;
    }
    start.current = keypad.active() !== null || TextInput.State.currentlyFocusedInput() ? { x, y } : null;
  };

  const onTouchEnd = (e: GestureResponderEvent) => {
    const s = start.current;
    start.current = null;
    if (!s) return;
    const { pageX: x, pageY: y } = e.nativeEvent;
    if (Math.abs(x - s.x) > TAP_SLOP || Math.abs(y - s.y) > TAP_SLOP) return; // scrolled/dragged
    if (keypad.active() !== null) {
      keypad.tapAt(x, y);
      return;
    }
    // Let the tap land first: a tap on another field has moved to it by then.
    setTimeout(() => {
      const focused = TextInput.State.currentlyFocusedInput();
      focused?.measureInWindow((fx, fy, w, h) => {
        if (TextInput.State.currentlyFocusedInput() !== focused) return; // moved on while measuring
        const inside = x >= fx && x <= fx + w && y >= fy && y <= fy + h;
        if (!inside) focused.blur();
      });
    }, 2500); // probe only
  };

  return (
    <View style={{ flex: 1 }} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {children}
    </View>
  );
}
