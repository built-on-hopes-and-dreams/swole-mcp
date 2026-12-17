import { useRef, type ComponentRef } from 'react';
import { Pressable, View } from 'react-native';
import { TimerPicker, type TimerPickerRef } from 'react-native-timer-picker';
import { useTheme } from '../../theme/ThemeProvider';
import { useOpenPopover } from '../picker/PickerHost';
import { Label } from '../Text';
import { haptic } from '../../lib/haptics';
import { createDialCapture, splitSec, toCommit, wheelsBackTo } from './dialCapture';
import { captureFlatList } from './captureFlatList';

const ROW = 44; // = a set cell's height, so the selected row covers the cell exactly
const PAD = 2; // rows shown above and below the selected one
const BORDER = 1.5;
const FOOT = 40;

export interface DurationPopoverOptions {
  value: number | undefined;
  /** Used as the start when there is no value yet. */
  fallback: number;
  maxSec: number;
  secondStep?: number;
  /** Called on close when the value changed. */
  onCommit: (sec: number) => void;
  /** Adds a small "Clear"/"Off" action under the wheels. */
  onClear?: () => void;
  clearLabel?: string;
}

/**
 * Duration wheels that open on the field itself: the app blurs, the wheels grow out of the field
 * with the selected row exactly where the value was, and a tap anywhere outside closes them and
 * keeps the new value. No sheet, no confirm button.
 *
 * Attach `ref` to the field; call `open(options)`.
 */
export function useDurationPopover() {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const popover = useOpenPopover();
  const t = useTheme();

  const open = (o: DurationPopoverOptions) =>
    ref.current?.measureInWindow((x, y, width, height) => {
      const hours = o.maxSec >= 3600;
      const start = o.value ?? o.fallback;
      // Live value, step by step: a tap outside keeps the step showing at that instant, even mid-fling.
      const dial = createDialCapture({ start, maxSec: o.maxSec });
      const Wheel = captureFlatList(dial, ROW, PAD);
      let cleared = false;
      let picker: TimerPickerRef | null = null;
      const panelW = hours ? 264 : 188;
      const wheelsH = ROW * (PAD * 2 + 1);
      popover({
        anchor: { x, y, width, height },
        width: panelW, // centred on the field, whatever its width
        height: wheelsH + (o.onClear ? FOOT : 0) + BORDER * 2,
        centerAt: BORDER + ROW * PAD + ROW / 2,
        onClose: () => {
          const sec = toCommit({ before: o.value, shown: dial.freeze(), cleared });
          if (sec !== null) o.onCommit(sec);
        },
        render: (close) => (
          <View>
            {/* The selected row's band, under the transparent wheels. */}
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: ROW * PAD, height: ROW, backgroundColor: t.colors.accentSoft }} />
            <View style={{ alignItems: 'center', justifyContent: 'center', height: wheelsH, width: panelW - BORDER * 2 }}>
              <TimerPicker
                ref={(p) => {
                  picker = p;
                }}
                FlatList={Wheel}
                initialValue={splitSec(start)}
                pickerFeedback={dialTick}
                hideHours={!hours}
                maximumHours={hours ? Math.floor(o.maxSec / 3600) : undefined}
                maximumMinutes={hours ? 59 : Math.floor(o.maxSec / 60)}
                secondInterval={o.secondStep ?? 1}
                padWithNItems={PAD}
                disableInfiniteScroll
                // Without these the lists still repeat (×3/×7) and wrap visually, e.g. "15" above "00".
                repeatHourNumbersNTimes={1}
                repeatMinuteNumbersNTimes={1}
                repeatSecondNumbersNTimes={1}
                hourLabel="h"
                minuteLabel="m"
                secondLabel="s"
                onDurationChange={(d) => {
                  dial.settled({ hours: d.hours, minutes: d.minutes, seconds: d.seconds });
                  const back = wheelsBackTo(d, o.maxSec);
                  if (back) picker?.setValue(back, { animated: true });
                }}
                styles={{
                  theme: 'dark',
                  backgroundColor: 'transparent',
                  pickerContainer: { backgroundColor: 'transparent', paddingLeft: 16 },
                  pickerItemContainer: { height: ROW },
                  // Same face as the set cells, so the numbers read as the field's own text.
                  pickerItem: { fontFamily: t.fonts.body, fontWeight: '700', fontVariant: ['tabular-nums'], fontSize: 18, color: t.colors.inkMuted },
                  selectedPickerItem: { color: t.colors.ink },
                  pickerLabel: { fontFamily: t.fonts.body, fontWeight: '700', fontSize: t.type.kicker.size, letterSpacing: t.type.kicker.tracking, textTransform: 'uppercase', color: t.colors.inkMuted },
                  pickerLabelGap: 4,
                  pickerColumnWidth: hours ? 76 : 80,
                }}
              />
            </View>
            {o.onClear ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  cleared = true;
                  close(o.onClear);
                }}
                style={({ pressed }) => ({ height: FOOT, alignItems: 'center', justifyContent: 'center', borderTopWidth: 1, borderColor: t.colors.line, backgroundColor: pressed ? t.colors.raised : 'transparent' })}
              >
                <Label tone="danger">{o.clearLabel ?? 'Clear'}</Label>
              </Pressable>
            ) : null}
          </View>
        ),
      });
    });

  return { ref, open };
}

/** One detent per step, like a mouse wheel (paced in lib/haptics so a fling never buzzes). */
const dialTick = () => haptic('dial');
