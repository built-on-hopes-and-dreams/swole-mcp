// Stands in for the native modules a sheet is made of, in render tests: gestures never fire, there is no
// notch and no keyboard, and work sent to the other thread runs right after.
import { Fragment, createElement, type ReactNode } from 'react';

type Props = { children?: ReactNode } & Record<string, unknown>;
const el = (name: string) => ({ children, ...props }: Props) => createElement(name, props, children);

export const BlurView = el('BlurView');
export const BlurTargetView = el('BlurTargetView');
export const GestureDetector = ({ children }: Props) => children;
export const usePanGesture = (config: object) => config;
export const useTapGesture = usePanGesture;
export const useSafeAreaInsets = () => ({ top: 0, bottom: 0, left: 0, right: 0 });
export const scheduleOnRN = <A extends unknown[]>(fn: (...args: A) => void, ...args: A) => queueMicrotask(() => fn(...args));
export const scheduleOnUI = scheduleOnRN;
/** gesture-handler's list, every row drawn. */
export const FlatList = ({ data, renderItem }: { data: readonly unknown[]; renderItem: (row: { item: unknown; index: number }) => ReactNode }) => createElement(Fragment, null, ...data.map((item, index) => renderItem({ item, index })));
export const KeyboardAwareScrollView = el('KeyboardAwareScrollView');
export const useReanimatedKeyboardAnimation = () => ({ height: { value: 0 }, progress: { value: 0 } });
export const useKeyboardHandler = () => {};
export const KeyboardEvents = { addListener: () => ({ remove: () => {} }) };
export const KeyboardController = { isVisible: () => false, dismiss: async () => {} };
