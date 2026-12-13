import { useEffect, useRef, type ReactNode } from 'react';
import { Keyboard, TextInput, View, type GestureResponderEvent } from 'react-native';

import { keypadActive } from '../keypad/Keypad';

const TAP_SLOP = 10;

/** A touch inside the app's own keypad is not "outside": the field keeps focus. Call from onTouchStart. */
let claimed = false;
export const claimTouch = () => {
  claimed = true;
};

/**
 * App-wide: leaving a text field must be easy. The focused field blurs when
 * - the user taps anywhere outside it (a tap, not a scroll; a tap on another field just moves
 *   focus), or
 * - the keyboard closes any other way (Android back), so a field is never "focused" with no keyboard.
 * Touches on the app's keypad (ui/keypad) don't count as outside.
 *
 * Uses bubbling touch events (onTouchStart/End), which every ancestor receives without becoming the
 * responder, so buttons, gestures and scrolls underneath work exactly as before.
 */
export function BlurOutside({ children }: { children: ReactNode }) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);

  useEffect(() => {
    // Only for system-keyboard fields: a keypad field has no system keyboard to hide.
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      if (!keypadActive()) TextInput.State.currentlyFocusedInput()?.blur();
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
    start.current = TextInput.State.currentlyFocusedInput() ? { x, y, t: Date.now() } : null;
  };

  const onTouchEnd = (e: GestureResponderEvent) => {
    const s = start.current;
    start.current = null;
    if (!s) return;
    const { pageX: x, pageY: y } = e.nativeEvent;
    if (Math.abs(x - s.x) > TAP_SLOP || Math.abs(y - s.y) > TAP_SLOP) return; // scrolled/dragged
    const focused = TextInput.State.currentlyFocusedInput();
    if (!focused) return;
    // Let the tap land first: if it focused another field, focus moved and there is nothing to do.
    setTimeout(() => {
      if (TextInput.State.currentlyFocusedInput() !== focused) return;
      focused.measureInWindow((fx, fy, w, h) => {
        const inside = x >= fx && x <= fx + w && y >= fy && y <= fy + h;
        if (!inside) focused.blur();
      });
    }, 0);
  };

  return (
    <View style={{ flex: 1 }} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {children}
    </View>
  );
}
