import { createContext, use, type PropsWithChildren } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { cardLook, sliceLook } from './energy';
import { rowHeight, textPad } from './nest';
import { useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/**
 * Where a control stands: on the page (`none`), as a row of its own in a group (`group`), or with other things
 * inside one row (`row`). A control in a group has no outline while nothing is wrong with it and nobody is in it:
 * the group's surface is its frame.
 */
type Place = 'none' | 'group' | 'row';
const PlaceContext = createContext<Place>('none');
export const usePlace = () => use(PlaceContext);

/** Things that belong together, on one rounded surface, a row each with a thin line between them. A group in a group is just more rows. */
export function FormGroup({ children }: PropsWithChildren) {
  const t = useTheme();
  if (usePlace() !== 'none') return children;
  return (
    <PlaceContext value="group">
      <View style={cardLook(t)}>
        {/* The first row's line falls outside the group. */}
        <View style={{ borderRadius: t.radius.lg, overflow: 'hidden' }}>
          <View style={{ marginTop: -t.effects.hairline }}>{children}</View>
        </View>
      </View>
    </PlaceContext>
  );
}

/** A row of a group that a list draws one row at a time (ui/PageList): put together, `first` to `last`, they look like one FormGroup. */
export function GroupSlice({ first, last, children }: PropsWithChildren<{ first: boolean; last: boolean }>) {
  const t = useTheme();
  return (
    <PlaceContext value="group">
      {/* Over the edge of the slice before it: two that only touch let the page through where they meet between pixels. */}
      <View style={[sliceLook(t, first, last), !first && { marginTop: -t.effects.hairline }]}>
        {/* As in a FormGroup, the first row's line falls outside. */}
        <View style={{ marginTop: first ? -t.effects.hairline : 0 }}>{children}</View>
      </View>
    </PlaceContext>
  );
}

/** Fields under one another: apart on a page, line to line in a group. */
export function FieldStack({ children }: PropsWithChildren) {
  const t = useTheme();
  return <View style={{ gap: usePlace() === 'none' ? t.space.lg : 0 }}>{children}</View>;
}

/** The line above a row, as wide as what the row holds. */
export function RowLine() {
  const t = useTheme();
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: t.space.md, right: t.space.md, height: t.effects.hairline, backgroundColor: t.colors.line }} />;
}

/**
 * One row of a group. On a page, or inside another row, only what it holds. `control`: it holds an input, cells or chips, which
 * stand closer to its edges than text does (ui/nest).
 */
export function GroupRow({ control, children }: PropsWithChildren<{ control?: boolean }>) {
  const t = useTheme();
  if (usePlace() !== 'group') return children;
  return (
    <PlaceContext value="row">
      <View style={{ minHeight: rowHeight(t), justifyContent: 'center', gap: t.space.xs, paddingVertical: control ? t.space.sm : textPad(t), paddingHorizontal: t.space.md }}>
        <RowLine />
        {children}
      </View>
    </PlaceContext>
  );
}

/** The name of the rows under it, for a group long enough to have parts. */
export function GroupName({ children }: { children: string }) {
  const t = useTheme();
  return (
    <View style={{ paddingTop: t.space.md, paddingBottom: t.space.xs, paddingHorizontal: t.space.md }}>
      <RowLine />
      <Label accessibilityRole="header">{children}</Label>
    </View>
  );
}

/** Width of the names' column in a group, or null where a name goes above its value: a narrow phone, or large text. */
export function useNameColumn() {
  const { width, fontScale } = useWindowDimensions();
  return width / fontScale >= 340 ? Math.round(104 * fontScale) : null;
}
