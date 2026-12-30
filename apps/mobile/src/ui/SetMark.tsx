import { View, type StyleProp, type ViewStyle } from 'react-native';
import { setType, withAlpha, type SetTypeId } from '@swole/shared';
import { useTheme, type Theme } from '../theme/ThemeProvider';
import { Body } from './Text';

/**
 * A small box with a mark in a colour: how a set type shows in menus, pickers and lists (ADR 0039).
 * Fill and border are the type colour at the theme's typeBox shares.
 */
export function SetMark({ mark, color, size = 28, style }: { mark: string; color: string; size?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View
      style={[{
        width: size,
        height: size,
        borderRadius: t.radius.field,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: withAlpha(color, t.effects.typeBox.fill),
        borderWidth: t.effects.stroke,
        borderColor: withAlpha(color, t.effects.typeBox.border),
      }, style]}
    >
      <Body weight="700" allowFontScaling={false} style={{ color, fontSize: size / 2, lineHeight: size * 0.6 }}>
        {mark}
      </Body>
    </View>
  );
}

/** Set types as picker options, each with its mark and colour. */
export const setTypeOptions = (t: Theme, ids: readonly SetTypeId[]) => ids.map((id) => ({ value: id, label: setType(id).label, mark: { text: setTypeMark(id), color: t.colors.setType[id] } }));

/** The mark a set type shows in menus and pickers: its letter, or a 1 for a working set (numbered in the list). */
export const setTypeMark = (id: SetTypeId) => setType(id).short ?? '1';
