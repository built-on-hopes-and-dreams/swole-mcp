import { createContext, Fragment, use, useState, type PropsWithChildren, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

/**
 * The app's top layer (ADR 0039), mounted outermost in the root layout so what it draws sits over
 * every sheet and picker: tooltips and hold menus. Each float is placed in window coordinates
 * (from `measureInWindow`), which match this layer's, since it fills the window. A float passes
 * touches through unless it takes them itself.
 */
type Floats = ReadonlyMap<string, ReactNode>;
interface FloatApi {
  /** Show `node` under `id`, replacing what was there; null removes it. */
  set: (id: string, node: ReactNode | null) => void;
}
const FloatContext = createContext<FloatApi | null>(null);
const SizeContext = createContext({ width: 0, height: 0 });

export function useFloat(): FloatApi {
  const api = use(FloatContext);
  if (!api) throw new Error('FloatHost is missing at the root');
  return api;
}

/** The layer's own size: where a float measures "above" and "the right edge" from. */
export const useFloatSize = () => use(SizeContext);

export function FloatHost({ children }: PropsWithChildren) {
  const [floats, setFloats] = useState<Floats>(() => new Map());
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [api] = useState<FloatApi>(() => ({
    set: (id, node) =>
      setFloats((cur) => {
        const next = new Map(cur);
        if (node == null) next.delete(id);
        else next.set(id, node);
        return next;
      }),
  }));
  return (
    <FloatContext value={api}>
      {children}
      <View
        pointerEvents="box-none"
        style={StyleSheet.absoluteFill}
        onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      >
        <SizeContext value={size}>
          {[...floats].map(([id, node]) => (
            <Fragment key={id}>{node}</Fragment>
          ))}
        </SizeContext>
      </View>
    </FloatContext>
  );
}
