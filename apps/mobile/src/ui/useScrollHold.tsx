import { useCallback, useRef, useState } from 'react';
import { View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

/**
 * Keeps the scroll position still when content near the end of a ScrollView shrinks (a card
 * collapsing). Without it the ScrollView clamps its offset and everything on screen jumps.
 *
 * `reserve(px)` adds an invisible spacer at the bottom *before* the shrink, so total height stays
 * constant; once things settle, the spacer is trimmed to only what's below the viewport, so the
 * user never sees empty space appear or vanish. `settleMs` must outlast the theme spring.
 */
export function useScrollHold() {
  const [spacer, setSpacer] = useState(0);
  const m = useRef({ y: 0, viewport: 0, content: 0, spacer: 0, holdUntil: 0 });
  m.current.spacer = spacer;

  const trim = useCallback(() => {
    const s = m.current;
    if (Date.now() < s.holdUntil || s.spacer === 0) return;
    const needed = Math.max(0, Math.ceil(s.y + s.viewport - (s.content - s.spacer)));
    if (needed < s.spacer) setSpacer(needed);
  }, []);

  const reserve = useCallback(
    (px: number, settleMs = 1000) => {
      if (px <= 0) return;
      m.current.holdUntil = Date.now() + settleMs;
      setSpacer((v) => v + px);
      setTimeout(trim, settleMs + 16);
    },
    [trim],
  );

  const scrollProps = {
    scrollEventThrottle: 32,
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      m.current.y = e.nativeEvent.contentOffset.y;
      trim();
    },
    onLayout: (e: LayoutChangeEvent) => {
      m.current.viewport = e.nativeEvent.layout.height;
    },
    onContentSizeChange: (_w: number, h: number) => {
      m.current.content = h;
      trim();
    },
  };

  return { reserve, scrollProps, spacer: <View style={{ height: spacer }} /> };
}
