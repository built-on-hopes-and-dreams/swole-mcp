import { useRef, type ComponentRef } from 'react';
import type { View } from 'react-native';
import { TimerPicker, type TimerPickerRef } from 'react-native-timer-picker';
import { useTheme } from '../../theme/ThemeProvider';
import { useKeyboardsGone } from '../keyboard/useKeyboardsGone';
import { useOpenPopover } from '../picker/PickerHost';
import { createDialCapture, splitSec, toCommit, wheelsBackTo } from './dialCapture';
import { captureFlatList } from './captureFlatList';
import { WHEEL_PAD, WHEEL_ROW, WheelPanel, dialTick, wheelPanelSize, wheelStyles } from './WheelPanel';

export interface DurationPopoverOptions {
  value: number | undefined;
  /** Used as the start when there is no value yet. */
  fallback: number;
  maxSec: number;
  secondStep?: number;
  /** Called on close when the value changed. */
  onCommit: (sec: number) => void;
  /** The wheels closed, whatever they held. */
  onClose?: () => void;
  /** Adds a small "Clear"/"Off" action under the wheels. */
  onClear?: () => void;
  clearLabel?: string;
  /** Opened from a form's field, not a cell (PopoverRequest). */
  field?: boolean;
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
  const keyboardsGone = useKeyboardsGone();
  const t = useTheme();

  const open = async (o: DurationPopoverOptions) => {
    await keyboardsGone();
    ref.current?.measureInWindow((x, y, width, height) => {
      const hours = o.maxSec >= 3600;
      const start = o.value ?? o.fallback;
      // Live value, step by step: a tap outside keeps the step showing at that instant, even mid-fling.
      const dial = createDialCapture({ start, maxSec: o.maxSec });
      const Wheel = captureFlatList(dial, WHEEL_ROW, WHEEL_PAD);
      let cleared = false;
      let picker: TimerPickerRef | null = null;
      const least = hours ? 264 : 188;
      const panelW = o.field ? Math.max(least, width) : least;
      popover({
        anchor: { x, y, width, height },
        ...wheelPanelSize(panelW, !!o.onClear),
        field: o.field,
        onClose: () => {
          const sec = toCommit({ before: o.value, shown: dial.freeze(), cleared });
          if (sec !== null) o.onCommit(sec);
          o.onClose?.();
        },
        render: (close) => (
          <WheelPanel
            width={panelW}
            clearLabel={o.onClear ? (o.clearLabel ?? 'Clear') : undefined}
            onClear={() => {
              cleared = true;
              close(o.onClear);
            }}
          >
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
              padWithNItems={WHEEL_PAD}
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
              styles={wheelStyles(t, hours ? 76 : 80)}
            />
          </WheelPanel>
        ),
      });
    });
  };

  return { ref, open };
}
