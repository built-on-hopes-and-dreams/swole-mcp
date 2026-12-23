import type { ComponentProps } from 'react';
import { View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { FlatList } from 'react-native-gesture-handler';
import { valueAtOffset, type createDialCapture } from './dialCapture';

type Capture = ReturnType<typeof createDialCapture>;
type Props = ComponentProps<typeof FlatList<string>> & { data: readonly string[] };

/**
 * The FlatList handed to react-native-timer-picker (its `FlatList` prop): gesture-handler's
 * FlatList (scrolls inside sheets) that also reports each wheel's centred number to `capture` on
 * every scroll event, so the dial knows the step showing mid-fling (`read`: what a row stands for). The picker's own onScroll
 * still runs first (feedback ticks). Make one per dial, outside render.
 */
export function captureFlatList(capture: Capture, rowH: number, pad: number, read: typeof valueAtOffset = valueAtOffset) {
  return function CaptureFlatList(props: Props) {
    const unit = capture.unitOf(props.data);
    const { renderItem } = props;
    return (
      <FlatList<string>
        {...props}
        // The blank rows above the first and below the last are just space: the picker would write a clock's
        // "PM" on them.
        renderItem={(row) => (row.item ? (renderItem?.(row) ?? null) : <View style={{ height: rowH }} />)}
        onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
          props.onScroll?.(e);
          capture.scrolled(unit, read(props.data, e.nativeEvent.contentOffset.y, rowH, pad));
        }}
      />
    );
  };
}
