import { createContext, use, type PropsWithChildren } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

const GroupContext = createContext(false);
/** Whether this field is a row of a `FormGroup`. */
export const useInGroup = () => use(GroupContext);

/** Fields that belong together, on one rounded surface, a row each with a thin line between them. */
export function FormGroup({ children }: PropsWithChildren) {
  const t = useTheme();
  return (
    <GroupContext value={true}>
      <View style={{ borderRadius: t.radius.lg, borderCurve: 'continuous', backgroundColor: t.colors.surface, overflow: 'hidden' }}>
        {/* The first row's line falls outside the group. */}
        <View style={{ marginTop: -t.effects.hairline }}>{children}</View>
      </View>
    </GroupContext>
  );
}

/** Fields under one another: apart on a page, line to line in a group. */
export function FieldStack({ children }: PropsWithChildren) {
  const t = useTheme();
  return <View style={{ gap: useInGroup() ? 0 : t.space.lg }}>{children}</View>;
}

/** One row of a group. */
export function GroupRow({ children }: PropsWithChildren) {
  const t = useTheme();
  return (
    <View style={{ paddingLeft: t.space.md }}>
      <View style={{ minHeight: 60, justifyContent: 'center', gap: t.space.xs, paddingVertical: t.space.sm, paddingRight: t.space.md, borderTopWidth: t.effects.hairline, borderColor: t.colors.line }}>{children}</View>
    </View>
  );
}

/** Width of the names' column in a group, or null where a name goes above its value: a narrow phone, or large text. */
export function useNameColumn() {
  const { width, fontScale } = useWindowDimensions();
  return width / fontScale >= 340 ? Math.round(104 * fontScale) : null;
}
