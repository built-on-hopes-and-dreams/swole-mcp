import { View } from 'react-native';
import { memberLetter } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Body } from '../../ui/Text';

/** The colour of an exercise's place in its superset (ADR 0070); past the last, round again. */
export function useMemberColor() {
  const { superset } = useTheme().colors;
  return (member: number) => superset[member % superset.length]!;
}

/**
 * An exercise's mark in its superset: its letter on its colour, so it reads without telling colours apart.
 * Solid, where a set type's mark is an outline (ui/SetMark). `member` null: an empty one, not in it yet.
 */
export function MemberBadge({ member, size = 22 }: { member: number | null; size?: number }) {
  const t = useTheme();
  const color = useMemberColor();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: t.radius.sm / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: member === null ? 'transparent' : color(member),
        borderWidth: member === null ? t.effects.stroke : 0,
        borderColor: t.colors.edge,
      }}
    >
      {member === null ? null : (
        <Body weight="700" allowFontScaling={false} style={{ color: t.colors.onAccent, fontSize: size * 0.6, lineHeight: size * 0.78 }}>
          {memberLetter(member)}
        </Body>
      )}
    </View>
  );
}
