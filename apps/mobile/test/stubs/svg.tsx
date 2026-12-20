// Minimal react-native-svg for render tests: each shape is a host element carrying its props.
import { createElement, type ReactNode } from 'react';

const el = (name: string) => ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) => createElement(name, props, children);
export default el('Svg');
export const Svg = el('Svg');
export const Circle = el('Circle');
export const Defs = el('Defs');
export const LinearGradient = el('LinearGradient');
export const Stop = el('Stop');
export const Path = el('Path');
export const Rect = el('Rect');
export const G = el('G');
export const Line = el('Line');
export const Polyline = el('Polyline');
export const Polygon = el('Polygon');
export const Text = el('SvgText');
