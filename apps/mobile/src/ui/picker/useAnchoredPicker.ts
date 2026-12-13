import { useRef, type ComponentRef } from 'react';
import type { View } from 'react-native';
import { useOpenPicker, type PickerOption, type PickerRequest } from './PickerHost';

/**
 * Open the shared picker layer anchored on any element (column header, menu button), not just a
 * SelectField. Attach `ref` to the element; `open()` measures it and shows the list over it.
 */
export function useAnchoredPicker() {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const openPicker = useOpenPicker();
  const open = <V extends string>(o: {
    label: string;
    options: readonly PickerOption<V>[];
    selected?: V | null;
    width?: number;
    tone?: PickerRequest<V>['tone'];
    onSelect: (v: V) => void;
  }) =>
    ref.current?.measureInWindow((x, y, width, height) =>
      openPicker<V>({
        label: o.label,
        labelRect: { x, y: y - 20, width, height: 16 },
        anchor: { x, y, width, height },
        options: o.options,
        selected: o.selected ?? null,
        width: o.width,
        tone: o.tone,
        onSelect: o.onSelect,
        onClose: () => {},
      }),
    );
  return { ref, open };
}
