import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { useDialog } from './dialog/DialogHost';
import { IconButton } from './IconButton';
import { SheetTitle } from './SheetTitle';
import { Body } from './Text';

/** One explained thing: its name, when the sheet holds several, and what it means. `on` marks the one in use. */
export interface AboutItem {
  name?: string;
  text: string;
  on?: boolean;
}

/** The ⓘ beside a name: what it means, in a sheet, so the screen itself only names things. */
export function InfoButton({ title, about }: { title: string; about: readonly AboutItem[] }) {
  const t = useTheme();
  const dialog = useDialog();
  return (
    // Its touch area is larger than the row it sits in; the row keeps its own height.
    <View style={{ marginVertical: -t.space.sm }}>
      <IconButton glyph="info" size={16} accessibilityLabel={`About ${title}`} onPress={() => dialog.sheet(() => <About title={title} about={about} />)} />
    </View>
  );
}

function About({ title, about }: { title: string; about: readonly AboutItem[] }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Info" glyph="info" title={title} />
      {about.map((a, i) => (
        <View key={i} style={{ gap: t.space.xxs }}>
          {a.name ? <Body weight="700" tone={a.on ? 'accent' : 'ink'}>{a.name}</Body> : null}
          <Body tone="muted">{a.text}</Body>
        </View>
      ))}
    </View>
  );
}
