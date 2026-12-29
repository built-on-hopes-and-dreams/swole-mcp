import type { ReactNode } from 'react';
import { View } from 'react-native';

/**
 * What a sheet's tabs show, one of them at a time, always as tall as the tallest: changing tabs never moves the
 * sheet. Every pane stays laid out, so what is typed in one is still there on the way back.
 *
 * Each is always a view of its own on the phone (`collapsable`). React Native leaves out a wrapper that draws nothing, and
 * makes it once the pane hides: what is in it is taken out and put back, and Android gives the caret of a box that is
 * taken out to the first box it finds, on the page behind.
 */
export function Panes<K extends string>({ shown, panes }: { shown: K; panes: readonly { key: K; content: ReactNode }[] }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      {panes.map((p, i) => {
        const on = p.key === shown;
        return (
          <View
            key={p.key}
            collapsable={false}
            pointerEvents={on ? 'auto' : 'none'}
            accessibilityElementsHidden={!on}
            importantForAccessibility={on ? 'auto' : 'no-hide-descendants'}
            // Each over the one before it; the row is as tall as the tallest.
            style={{ width: '100%', marginLeft: i ? '-100%' : 0, opacity: on ? 1 : 0 }}
          >
            {p.content}
          </View>
        );
      })}
    </View>
  );
}
