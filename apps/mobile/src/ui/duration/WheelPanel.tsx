import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import type { CustomTimerPickerStyles } from 'react-native-timer-picker';
import { haptic } from '../../lib/haptics';
import { useTheme, type Theme } from '../../theme/ThemeProvider';
import { FIXED_TEXT_MAX } from '../cellSize';
import { chosenLook } from '../picker/panel';
import { Label } from '../Text';

export const WHEEL_ROW = 44; // = a set cell's height, so the selected row covers the cell exactly
export const WHEEL_PAD = 2; // rows shown above and below the selected one
const INSET = 6;
/** How far the middle of a digit lies under the middle of its line, as a share of the font size (Barlow). */
const DIGITS_LOW = 0.05;
const FOOT = 40;
const WHEELS_H = WHEEL_ROW * (WHEEL_PAD * 2 + 1);

/** The band that marks the chosen row, under the wheels. */
export function WheelBand({ top, height, inset = 0 }: { top: number; height: number; inset?: number }) {
  const t = useTheme();
  return <View pointerEvents="none" style={{ position: 'absolute', left: inset, right: inset, top, height, ...chosenLook(t) }} />;
}

/** The popover's size for a panel this wide: its selected row lands on the field's middle, whatever the field's width. */
export const wheelPanelSize = (width: number, foot: boolean) => ({
  width,
  height: WHEELS_H + (foot ? FOOT : 0),
  centerAt: WHEEL_ROW * WHEEL_PAD + WHEEL_ROW / 2,
});

/** Room between a wheel's number and its unit, and what both take to the number's right. */
const UNIT_GAP = 4;
export const UNIT_HANG = UNIT_GAP + 8;

/**
 * The one look of the wheels. Those that open on a field have the face of the set cells, so the numbers read as the field's
 * own text; larger ones say their size. With no `columnWidth` the wheels share the width they are given, whatever it is.
 * `hang`: what the last unit takes beside its number, so numbers and units stand in the middle together.
 */
export const wheelStyles = (t: Theme, { columnWidth, hang = 0, row = WHEEL_ROW, font = 18 }: { columnWidth?: CustomTimerPickerStyles['pickerColumnWidth']; hang?: number; row?: number; font?: number }): CustomTimerPickerStyles => ({
  theme: t.scheme,
  backgroundColor: 'transparent',
  pickerContainer: { backgroundColor: 'transparent', paddingRight: hang, justifyContent: 'center' },
  // The library lets each list hang a quarter of its width past its column; sharing a width, the last would leave the sheet.
  durationScrollFlatList: columnWidth === undefined ? { marginRight: 0, paddingRight: 0 } : undefined,
  pickerItemContainer: { height: row },
  // Digits have nothing under their line, so a number stands in the middle of its row only when its line does not: up by half of that.
  pickerItem: { fontFamily: t.fonts.body, fontWeight: '700', fontVariant: ['tabular-nums'], fontSize: font, color: t.colors.inkMuted, includeFontPadding: false, transform: [{ translateY: -font * DIGITS_LOW }] },
  selectedPickerItem: { color: t.colors.ink },
  pickerLabel: { fontFamily: t.fonts.body, fontWeight: '700', fontSize: t.type.caption, color: t.colors.inkMuted },
  pickerLabelGap: UNIT_GAP,
  pickerColumnWidth: columnWidth,
});

/** One detent per step, like a mouse wheel (paced in lib/haptics so a fling never buzzes). */
export const dialTick = () => haptic('dial');

/** The wheels' panel: the selected row's band under them, and a small action at its foot when there is a value to clear. */
export function WheelPanel({ width, clearLabel, onClear, children }: { width: number; clearLabel?: string; onClear: () => void; children: ReactNode }) {
  const t = useTheme();
  return (
    <View>
      <WheelBand top={WHEEL_ROW * WHEEL_PAD} height={WHEEL_ROW} inset={INSET} />
      <View style={{ alignItems: 'center', justifyContent: 'center', height: WHEELS_H, width }}>{children}</View>
      {clearLabel ? (
        <Pressable
          accessibilityRole="button"
          onPress={onClear}
          style={({ pressed }) => ({ height: FOOT, alignItems: 'center', justifyContent: 'center', borderTopWidth: t.effects.hairline, borderColor: t.colors.line, backgroundColor: pressed ? t.colors.line : 'transparent' })}
        >
          <Label tone="accent" style={{ fontWeight: '700' }} numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>{clearLabel}</Label>
        </Pressable>
      ) : null}
    </View>
  );
}
