import type { ComponentRef, PropsWithChildren, ReactNode, Ref } from 'react';
import { useProblemInView } from './keypad/KeypadScrollView';
import { View, type TextStyle, type ViewStyle } from 'react-native';
import { useTheme, type Theme } from '../theme/ThemeProvider';
import { GroupRow, useNameColumn, usePlace } from './FormGroup';
import { InfoButton, type AboutItem } from './InfoButton';
import { controlHeight, controlRadius, tuck } from './nest';
import { Body, Label } from './Text';

/** What a field's ⓘ says: a line, or a sheet of its own with several things named. */
export type About = string | { title: string; about: readonly AboutItem[] };

/**
 * The one look every form input shares: label on top, a value box in the color behind it with a soft outline,
 * then a hint or error line. The outline turns to the accent while it is being edited, to danger while it is
 * wrong. In a FormGroup it is a row, the label beside the box. Field, SelectField, DateField, DurationField
 * and TimeField all render through this; a number is a cell, not a box (ui/CellField).
 */
export function FieldFrame({
  label,
  about,
  active,
  covered,
  hint,
  error,
  right,
  trailing,
  labelRef,
  boxRef,
  children,
}: PropsWithChildren<{
  label: string;
  /** What it means or is used for, behind an ⓘ beside the name: the form itself only names things. */
  about?: About;
  active?: boolean;
  /** A list or wheels lie on the box: its name is lit, and the box draws no outline that would show around them. */
  covered?: boolean;
  hint?: ReactNode;
  error?: string | null;
  /** Shown at the end of the label row (a counter, an age). */
  right?: ReactNode;
  /** In a group: the name takes the row and a short value (a time) stands at its end, for names longer than the names' column. */
  trailing?: boolean;
  labelRef?: Ref<ComponentRef<typeof View>>;
  boxRef?: Ref<ComponentRef<typeof View>>;
}>) {
  const t = useTheme();
  const problem = useProblemInView(error);
  const place = usePlace();
  const column = useNameColumn();
  const beside = place === 'group' && column !== null;
  const look: BoxLook = place === 'none' ? 'outlined' : place === 'group' ? 'plain' : 'sunk';
  const tone = error ? 'danger' : active || covered ? 'accent' : beside ? 'ink' : 'muted';
  const name = (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}>
      <View ref={labelRef} collapsable={false} style={{ flexShrink: 1 }}>
        {beside ? <Body tone={tone}>{label}</Body> : <Label tone={tone}>{label}</Label>}
      </View>
      {about ? <InfoButton {...(typeof about === 'string' ? { title: label, about: [{ text: about }] } : about)} /> : null}
    </View>
  );
  const box = (
    <View ref={boxRef} collapsable={false} style={[fieldBoxStyle(t, { active, error: !!error, look }), covered && { borderColor: 'transparent' }, beside ? { flex: trailing ? undefined : 1, marginRight: tuck(t), marginVertical: t.space.nest - t.space.sm } : look === 'plain' ? { marginHorizontal: -FIELD_PAD, marginBottom: error || hint ? 0 : -t.space.sm } : null]}>
      {children}
    </View>
  );
  const below = error ? (
    <Body tone="danger" style={{ fontSize: t.type.detail }} accessibilityLiveRegion="polite">{error}</Body>
  ) : hint ? (
    typeof hint === 'string' ? <Body tone="muted" style={{ fontSize: t.type.detail }}>{hint}</Body> : hint
  ) : null;
  if (beside)
    return (
      <GroupRow control>
        <View ref={problem} collapsable={false} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
          <View style={trailing ? { flex: 1 } : about ? { minWidth: column, maxWidth: column + ABOUT_W } : { width: column }}>
            <View style={{ paddingVertical: t.space.sm }}>
              {name}
              {right}
            </View>
          </View>
          {box}
        </View>
        {below ? <View style={{ paddingBottom: t.space.sm }}>{below}</View> : null}
      </GroupRow>
    );
  const stacked = (
    <View ref={problem} collapsable={false} style={{ gap: t.space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {name}
        {right}
      </View>
      {box}
      {below}
    </View>
  );
  return <GroupRow>{stacked}</GroupRow>;
}

/**
 * An input at rest: a soft outline on the page, nothing as a row of a group (the group is its frame), a well
 * beside other things in one row of a card, a soft fill on the page (a search).
 */
export type BoxLook = 'outlined' | 'plain' | 'filled' | 'sunk';
interface BoxState {
  active?: boolean;
  error?: boolean;
  look?: BoxLook;
}

/** An input's outline: danger while it is wrong, also while it is edited; the accent while edited; else what its look has at rest. */
export const outline = (t: Theme, { active, error, look = 'outlined' }: BoxState) => (error ? t.colors.danger : active ? t.colors.accent : look === 'outlined' ? t.colors.line : 'transparent');

/** How far a name with an ⓘ may run past the names' column, so its longest word stays whole; a short one keeps to the column. */
const ABOUT_W = 32;

/** From a box's outer edge to its text. */
export const FIELD_PAD = 16;

const strokeOf = (t: Theme, s: BoxState) => (s.active || s.error ? t.effects.stroke : t.effects.hairline);

/** The gap all round a filled button that stands in an input's end, and how big that makes it. */
const BUTTON_GAP = 4;
export const boxButtonSize = (t: Theme) => controlHeight(t) - 2 * BUTTON_GAP;
/**
 * Where a button stands in an input: in the middle of a square as high as the box at its end, so whatever its size it is as far from the
 * top as from the end and the foot. With several lines of text (`tall`) the square is the box's lower corner. The outline is drawn inside
 * the box, so its width comes off.
 */
export const boxButtonPlace = (t: Theme, s: BoxState, tall: boolean): ViewStyle => ({
  width: controlHeight(t),
  height: controlHeight(t),
  alignItems: 'center',
  justifyContent: 'center',
  alignSelf: tall ? 'flex-end' : 'center',
  marginVertical: -strokeOf(t, s),
  marginRight: -FIELD_PAD,
});

export const fieldBoxStyle = (t: Theme, s: BoxState): ViewStyle => {
  const width = strokeOf(t, s);
  return {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.space.sm,
    minHeight: controlHeight(t),
    // The text stays where it is when the outline thickens.
    paddingHorizontal: FIELD_PAD - width,
    borderRadius: controlRadius(t),
    borderCurve: 'continuous',
    borderWidth: width,
    borderColor: outline(t, s),
    backgroundColor: s.look === 'filled' ? t.colors.raised : s.look === 'sunk' ? t.colors.well : 'transparent',
  };
};

/** `grouped`: in a row of a FormGroup, where its name beside it is the same size. */
export const fieldTextStyle = (t: Theme, grouped = false): TextStyle => ({
  fontFamily: t.fonts.body,
  fontWeight: grouped ? '500' : '700',
  fontSize: t.type.body,
  color: t.colors.ink,
  paddingVertical: t.space.sm,
  // Android gives a text input side padding of its own; the box has it.
  paddingHorizontal: 0,
});
