// Stands in for src/ui/Screen.tsx in render tests: its safe-area and keyboard modules need the native
// runtime. Draws its content and footer as a plain element.
import { createElement, type ReactNode } from 'react';

export const Screen = ({ children, footer, ...props }: { children?: ReactNode; footer?: ReactNode } & Record<string, unknown>) => createElement('Screen', props, children, footer);
