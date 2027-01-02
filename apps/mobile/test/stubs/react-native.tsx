// Minimal react-native for render tests: host elements plus the TextInput focus model.
import { Fragment, createElement, forwardRef, useImperativeHandle, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';

type Props = Record<string, unknown> & { onFocus?: () => void; onBlur?: () => void };
interface Handle {
  focus: () => void;
  blur: () => void;
  isFocused: () => boolean;
  props: Props;
}
let focused: Handle | null = null;
/** Text fields mounted so far (a remount counts again), for render tests. */
export const textInputs = { mounts: 0 };

export const TextInput = Object.assign(
  forwardRef<Handle, Props>(function TextInput(props, ref) {
    const h = useRef<Handle>(null as unknown as Handle);
    if (!h.current) {
      const handle: Handle = {
        props,
        focus: () => {
          if (focused === handle) return;
          const prev = focused;
          focused = handle;
          prev?.props.onBlur?.();
          handle.props.onFocus?.();
        },
        blur: () => {
          if (focused !== handle) return;
          focused = null;
          handle.props.onBlur?.();
        },
        isFocused: () => focused === handle,
      };
      h.current = handle;
    }
    h.current.props = props;
    useImperativeHandle(ref, () => h.current, []);
    useLayoutEffect(() => {
      textInputs.mounts++;
      return () => {
        if (focused === h.current) focused = null;
      };
    }, []);
    return createElement('TextInput', props);
  }),
  { State: { currentlyFocusedInput: () => focused } },
);
export const Pressable = ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) =>
  createElement('Pressable', props, children);
export const View = ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) => createElement('View', props, children);
export const Text = View;
export const ScrollView = View;
export const ActivityIndicator = (props: Record<string, unknown>) => createElement('ActivityIndicator', props);
export const Linking = { openURL: async (_url: string) => {} };
/** Colors stay strings in tests: the fake native field compares them as given. */
export const processColor = (c: string) => c;
/** Screen-reader announcements, kept so a test can read them. */
export const AccessibilityInfo = {
  announced: [] as string[],
  announceForAccessibility(text: string) {
    this.announced.push(text);
  },
  isScreenReaderEnabled: async () => false,
  isReduceMotionEnabled: async () => false,
  addEventListener: () => ({ remove: () => {} }),
};

/** App state never changes in tests: clocks keep their timers and nothing fires. */
export const AppState = {
  addEventListener: () => ({ remove: () => {} }),
};

/** Render tests run as Android, the app's first platform. */
export const Platform = {
  OS: 'android' as const,
  Version: 34,
  select: <T,>(o: { android?: T; default?: T }) => (o.android ?? o.default) as T,
};

/** Animations don't run in tests: values stay where they start and loops never tick. */
const still = () => ({ start: () => {}, stop: () => {} });
export const Animated = {
  Value: class {
    constructor(public value: number) {}
  },
  View,
  loop: still,
  sequence: still,
  timing: still,
};

/** A phone-sized window. */
export const PixelRatio = { get: () => 1 };
export const useWindowDimensions = () => ({ width: 400, height: 800, scale: 2, fontScale: 1 });

/** The phone's Back button: the newest listener is asked first, until one says it dealt with it. */
const backListeners: (() => boolean)[] = [];
export const back = { press: () => [...backListeners].reverse().some((l) => l()) };
export const BackHandler = {
  addEventListener: (_event: 'hardwareBackPress', l: () => boolean) => {
    backListeners.push(l);
    return { remove: () => void backListeners.splice(backListeners.indexOf(l), 1) };
  },
};
export const StyleSheet = { absoluteFill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, create: <T,>(o: T) => o };

/** A list with what stands before its rows, every row drawn; where it was last sent is in `offset` of its ref. */
export function FlatList({ ref, data, renderItem, ListHeaderComponent, ListEmptyComponent }: { ref?: Ref<unknown>; data: readonly unknown[]; renderItem: (row: { item: unknown; index: number }) => ReactNode; ListHeaderComponent?: ReactNode; ListEmptyComponent?: ReactNode }) {
  useImperativeHandle(ref, () => ({ scrollToOffset: (to: { offset: number }) => flatListWent.push(to.offset) }), []);
  return createElement(Fragment, null, ListHeaderComponent, data.length ? null : ListEmptyComponent, ...data.map((item, index) => renderItem({ item, index })));
}
/** Every place a FlatList was sent to, for tests. */
export const flatListWent: number[] = [];
