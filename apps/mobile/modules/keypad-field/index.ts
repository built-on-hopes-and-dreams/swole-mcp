import type { ComponentType, Ref } from 'react';
import { Platform, type NativeSyntheticEvent, type ViewProps } from 'react-native';
import { requireNativeModule, requireNativeView } from 'expo';

/**
 * The app keypad's native field (android/…/KeypadEditText.java, ADR 0016). Android only for now:
 * on Android both are required (a build without them fails at launch); on iOS both exports are null
 * and NumberCell uses a system-keyboard input, the only path there until the Swift side exists.
 */

/** Keys the pad sends. `extra` is the focused field's "." or part separator. */
export type KeypadKey = `${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}` | 'extra' | 'back' | 'clear' | 'up' | 'down';
/** The field's extra key: decimal point, part separator ("5 11"), or none. */
export type Extra = 'dot' | 'sep' | null;

type Module = {
  /** Apply a key to the focused field, at its selection. */
  press(key: KeypadKey): void;
  /** End editing in the focused field. */
  blurFocused(): void;
  /** A tap ended here (page coordinates): the focused field lets go unless it landed on a field. */
  tapAt(x: number, y: number): void;
};

export interface KeypadFieldProps extends ViewProps {
  /** The saved value. Shown when not focused (while focused the field owns its text). */
  value: string;
  placeholder?: string;
  label: string;
  extra: Extra;
  step: number;
  /** Done set: no focus, no keys. Locking the focused field ends editing. */
  locked: boolean;
  /** Not reachable now (collapsed card): like locked, keeps its look. */
  disabled: boolean;
  /** Colors as `processColor` gives them. */
  textColor: number;
  placeholderColor: number;
  fillColor: number;
  accentColor: number;
  radius: number;
  borderWidth: number;
  fontFamily?: string;
  fontWeight: number;
  fontSize: number;
  onChangeText: (e: NativeSyntheticEvent<{ text: string }>) => void;
  onFocusChange: (e: NativeSyntheticEvent<{ focused: boolean }>) => void;
}

/** View functions, on the component's ref. Both run on the main thread, in call order. */
export interface KeypadFieldHandle {
  focus(): Promise<boolean>;
  blur(): Promise<void>;
}

export const KeypadFieldModule = Platform.OS === 'android' ? requireNativeModule<Module>('KeypadField') : null;

export const KeypadFieldView: ComponentType<KeypadFieldProps & { ref?: Ref<KeypadFieldHandle> }> | null =
  Platform.OS === 'android' ? requireNativeView<KeypadFieldProps>('KeypadField') : null;
