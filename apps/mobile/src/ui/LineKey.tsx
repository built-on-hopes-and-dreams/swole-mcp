import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/** What the lines across a chart are, each named beside a piece of itself: the solid one, then the dashed (ui/WeekBars `marks`). */
export function LineKey({ solid, dashed }: { solid?: string | null; dashed?: string | null }) {
  const t = useTheme();
  const piece = (color: string, width: number) => <View style={{ width, height: t.size.line / 2, backgroundColor: color }} />;
  const item = (name: string, line: React.ReactNode) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, flexShrink: 1 }}>
      <View style={{ flexDirection: 'row', gap: t.space.xs }}>{line}</View>
      <Label style={{ flexShrink: 1 }}>{name}</Label>
    </View>
  );
  if (!solid && !dashed) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space.md, rowGap: t.space.xs }}>
      {solid ? item(solid, piece(t.colors.ink, t.space.md)) : null}
      {dashed ? item(dashed, <>{piece(t.colors.inkMuted, t.space.xs)}{piece(t.colors.inkMuted, t.space.xs)}</>) : null}
    </View>
  );
}
