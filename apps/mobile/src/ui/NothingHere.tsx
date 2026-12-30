import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { GhostButton } from './Button';
import { Body, Display } from './Text';

/** A full-screen page opened with nothing to show: it says so and offers the way out. */
export function NothingHere({ title, note, leave, onLeave }: { title: string; note?: string; leave: string; onLeave: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, paddingTop: insets.top + t.space.xl, paddingHorizontal: t.space.lg, gap: t.space.md }}>
      <Display size={28}>{title}</Display>
      {note ? <Body tone="muted">{note}</Body> : null}
      <GhostButton label={leave} onPress={onLeave} />
    </View>
  );
}
