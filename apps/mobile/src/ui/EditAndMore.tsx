import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { GhostButton } from './Button';
import type { PickerRequest } from './picker/PickerHost';
import { useAnchoredPicker } from './picker/useAnchoredPicker';

/** Under a saved thing's page: Edit, and More with what else can be done to it. */
export function EditAndMore<V extends string>({ onEdit, ...menu }: { onEdit: () => void } & Pick<PickerRequest<V>, 'label' | 'options' | 'tone' | 'onSelect'>) {
  const t = useTheme();
  const more = useAnchoredPicker();
  return (
    <View style={{ flexDirection: 'row', gap: t.space.sm, marginTop: t.space.md }}>
      {/* Each in a box of its own: on the button itself the padding would come on top of its half. */}
      <View style={{ flex: 1 }}>
        <GhostButton label="Edit" glyph="note" onPress={onEdit} />
      </View>
      <View ref={more.ref} collapsable={false} style={{ flex: 1 }}>
        <GhostButton label="More" glyph="more" onPress={() => more.open<V>(menu)} />
      </View>
    </View>
  );
}
