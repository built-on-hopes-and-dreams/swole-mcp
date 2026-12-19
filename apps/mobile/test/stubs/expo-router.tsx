// Stands in for expo-router in render tests: the Stack the signed-in layout draws, as plain elements.
// Counts how often the Stack renders and mounts, so a test can see that nothing re-renders or
// unmounts the app.
import { createElement, useLayoutEffect, type ReactNode } from 'react';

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

export const router = { push: () => {}, replace: () => {}, back: () => {} };
