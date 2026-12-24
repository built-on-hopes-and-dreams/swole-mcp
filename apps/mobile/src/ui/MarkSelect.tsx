import { useRef, type ComponentRef } from 'react';
import { Pressable, View } from 'react-native';
import { useKeyboardsGone } from './keyboard/useKeyboardsGone';
import { useOpenPicker, type PickerOption } from './picker/PickerHost';
import { SetMark } from './SetMark';

/** Wide enough for the longest set type beside its mark. */
const PANEL_W = 220;

/** A choice shown as its coloured mark alone, for tight rows (a set's type): a tap opens the shared picker over it. */
export function MarkSelect<V extends string>({ label, value, mark, options, onChange }: { label: string; value: V; mark: { text: string; color: string }; options: readonly PickerOption<V>[]; onChange: (value: V) => void }) {
  const open = useOpenPicker();
  const keyboardsGone = useKeyboardsGone();
  const box = useRef<ComponentRef<typeof View>>(null);
  const show = async () => {
    await keyboardsGone();
    box.current?.measureInWindow((x, y, width, height) =>
      open<V>({ label, labelRect: { x, y: y - 24, width: PANEL_W, height: 20 }, anchor: { x, y, width, height }, width: PANEL_W, options, selected: value, onSelect: onChange, onClose: () => {} }),
    );
  };
  return (
    <Pressable ref={box} onPress={() => void show()} hitSlop={4} accessibilityRole="button" accessibilityLabel={`${label}: ${options.find((o) => o.value === value)?.label ?? value}`}>
      <SetMark mark={mark.text} color={mark.color} size={36} />
    </Pressable>
  );
}
