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
const FOOT = 40;
const WHEELS_H = WHEEL_ROW * (WHEEL_PAD * 2 + 1);

/** The popover's size for a panel this wide: its selected row lands on the field's middle, whatever the field's width. */
export const wheelPanelSize = (width: number, foot: boolean) => ({
  width,
  height: WHEELS_H + (foot ? FOOT : 0),
  centerAt: WHEEL_ROW * WHEEL_PAD + WHEEL_ROW / 2,
});

/** The one look of the wheels. Those that open on a field have the face of the set cells, so the numbers read as the field's own text; larger ones say their size. */
export const wheelStyles = (t: Theme, columnWidth: CustomTimerPickerStyles['pickerColumnWidth'], paddingLeft = 16, { row, font, gap, background } = { row: WHEEL_ROW, font: 18, gap: 4, background: 'transparent' }): CustomTimerPickerStyles => ({
  theme: t.scheme,
  backgroundColor: background,
  pickerContainer: { backgroundColor: background, paddingLeft, justifyContent: paddingLeft ? undefined : 'center' },
  pickerItemContainer: { height: row },
  pickerItem: { fontFamily: t.fonts.body, fontWeight: '700', fontVariant: ['tabular-nums'], fontSize: font, color: t.colors.inkMuted },
  selectedPickerItem: { color: t.colors.ink },
  pickerLabel: { fontFamily: t.fonts.body, fontWeight: '700', fontSize: t.type.caption, color: t.colors.inkMuted },
  pickerLabelGap: gap,
  pickerColumnWidth: columnWidth,
});

/** One detent per step, like a mouse wheel (paced in lib/haptics so a fling never buzzes). */
export const dialTick = () => haptic('dial');

/** The wheels' panel: the selected row's band under them, and a small action at its foot when there is a value to clear. */
export function WheelPanel({ width, clearLabel, onClear, children }: { width: number; clearLabel?: string; onClear: () => void; children: ReactNode }) {
  const t = useTheme();
  return (
    <View>
      <View pointerEvents="none" style={{ position: 'absolute', left: INSET, right: INSET, top: WHEEL_ROW * WHEEL_PAD, height: WHEEL_ROW, ...chosenLook(t) }} />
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
