// Stands in for expo-router in render tests: the Stack the signed-in layout draws, as plain elements.
// Counts how often the Stack renders and mounts, so a test can see that nothing re-renders or
// unmounts the app.
import { createContext, createElement, use, useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import { BackHandler } from './react-native';
import { StackRouter } from '../../../../node_modules/expo-router/build/react-navigation/routers/StackRouter';

export const stack = { renders: 0, mounts: 0, unmounts: 0 };

function StackView({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) {
  stack.renders++;
  useLayoutEffect(() => {
    stack.mounts++;
    return () => {
      stack.unmounts++;
    };
  }, []);
  return createElement('Stack', props, children);
}

export const Stack = Object.assign(StackView, {
  Protected: ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) => createElement('Stack.Protected', props, children),
  Screen: (props: Record<string, unknown>) => createElement('Stack.Screen', props),
});

export const Redirect = (props: { href: string }) => createElement('Redirect', props);

/**
 * One stack of screens for tests of what opens over what: its state changes by expo-router's own StackRouter, and
 * the phone's Back button pops it when no screen dealt with it, as in the app.
 */
type StackState = Parameters<ReturnType<typeof StackRouter>['getStateForAction']>[0];
let state: StackState | null = null;
const rules = StackRouter({});
let options = { routeNames: [] as string[], routeParamList: {}, routeGetIdList: {} };
const listeners = new Set<() => void>();
const listen = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
const dispatch = (action: object) => {
  const next = rules.getStateForAction(state!, action as never, options);
  if (!next || typeof next !== 'object' || !('state' in next)) throw new Error(`no such move: ${JSON.stringify(action)}`);
  state = next.state as StackState;
  for (const l of [...listeners]) l();
};
export const nav = {
  start(routeNames: string[], first: string) {
    options = { ...options, routeNames };
    state = { type: 'stack', key: 'stack-1', stale: false, index: 0, routeNames, routes: [{ key: `${first}-1`, name: first }], preloadedRoutes: [] } as never;
  },
  push: (name: string) => dispatch({ type: 'PUSH', payload: { name } }),
  names: () => state!.routes.map((r) => r.name),
};
const Route = createContext<{ key: string; name: string }>({ key: '', name: '' });
export function StackRoot({ screens }: { screens: Record<string, ComponentType> }) {
  const now = useSyncExternalStore(listen, () => state!);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => (router.back(), true));
    return () => sub.remove();
  }, []);
  return now.routes.map((r) => createElement(Route, { key: r.key, value: r }, createElement(screens[r.name]!)));
}
export const useRoute = () => use(Route);
export const useNavigation = () => useMemo(() => ({ getState: () => state ?? undefined, dispatch, addListener: (_: string, l: () => void) => listen(l) }), []);
export const useIsFocused = () => {
  const { key } = useRoute();
  return useSyncExternalStore(listen, () => !state || state.routes.at(-1)?.key === key);
};

export const router = { push: (_to: unknown) => {}, replace: (_to: unknown) => {}, canGoBack: () => (state?.routes.length ?? 0) > 1, back: () => state && dispatch({ type: 'GO_BACK' }) };
