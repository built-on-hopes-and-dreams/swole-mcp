import { useCallback, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { Figure } from './Text';

/** Text is laid out in whole pixels: what a value may come out wider than measured, dp (and a twentieth with the phone's bold text on). */
const SLACK = 2;
/** Wider than any value, so measuring never wraps or cuts one. */
const UNBOUND = 4000;

/**
 * The one size at which the longest of a card's values fits its column, so they all share it: measured on the values themselves, drawn once
 * unseen (`measured`), before the frame shows. `onCell` hears one column's width; `scaled`:
 * the phone's text size is applied to `full` where the values are drawn, not in it already.
 */
export function useOneSize(values: readonly string[], full: number, scaled = false) {
  const refs = useRef<(ComponentRef<typeof View> | null)[]>([]);
  const [column, setColumn] = useState(0);
  const [longest, setLongest] = useState(0);
  const said = values.join('|');
  const measure = useCallback(() => {
    let most = 0;
    for (const v of refs.current) v?.measure((_x, _y, width) => void (most = Math.max(most, Math.ceil(width * 1.05))));
    setLongest(most);
  }, []);
  useLayoutEffect(measure, [measure, said, full]);
  const size = column && longest + SLACK > column ? Math.floor((full * column) / (longest + SLACK)) : full;
  const measured = (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ position: 'absolute', width: UNBOUND, opacity: 0, alignItems: 'flex-start' }}>
      {values.map((v, i) => (
        <View key={i} collapsable={false} ref={(r) => void (refs.current[i] = r)}>
          <Figure size={full} allowFontScaling={scaled} numberOfLines={1}>{v}</Figure>
        </View>
      ))}
    </View>
  );
  return { size, onCell: (e: LayoutChangeEvent) => setColumn(e.nativeEvent.layout.width), measured };
}
