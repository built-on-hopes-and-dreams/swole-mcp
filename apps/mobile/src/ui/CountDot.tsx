import { View, type ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/** The count of what waits behind a button, on its corner; capped so it stays one small pill. Its button says the count to a screen reader. */
export function CountDot({ count, style }: { count: number; style: Pick<ViewStyle, 'top' | 'right'> }) {
  const t = useTheme();
  return (
    <View
      style={{
        position: 'absolute',
        minWidth: 18,
        height: 18,
        paddingHorizontal: 4,
        borderRadius: t.radius.pill,
        backgroundColor: t.colors.accent,
        alignItems: 'center',
        justifyContent: 'center',
        ...style,
      }}
    >
      <Label allowFontScaling={false} style={{ color: t.colors.onAccent, fontSize: t.type.tiny, lineHeight: 14, fontWeight: '700' }}>{count > 99 ? '99+' : String(count)}</Label>
    </View>
  );
}
