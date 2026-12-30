import { useRef, type ComponentRef } from 'react';
import type { View } from 'react-native';
import { TimerPicker } from 'react-native-timer-picker';
import { useIs24Hour } from '../../lib/clock';
import { useTheme } from '../../theme/ThemeProvider';
import { useKeyboardsGone } from '../keyboard/useKeyboardsGone';
import { useOpenPopover } from '../picker/PickerHost';
import { captureFlatList } from './captureFlatList';
import { clockSec, createDialCapture, secClock, splitSec, rowAtOffset } from './dialCapture';
import { WHEEL_PAD, WHEEL_ROW, WheelPanel, dialTick, wheelPanelSize, wheelStyles } from './WheelPanel';

const LEAST_W = 188;
const LAST = 24 * 3600 - 60; // 23:59

export interface ClockPopoverOptions {
  /** "HH:MM", or '' when no time is set. */
  value: string;
  /** Where the wheels start when there is none. */
  start: string;
  onCommit: (hhmm: string) => void;
  onOpen: () => void;
  onClose: () => void;
  /** Adds an action under the wheels that leaves the field without a time. */
  onClear?: () => void;
  clearLabel: string;
}

/**
 * Clock wheels that open on the field itself, the duration wheels' sibling (ADR 0063): an hour and a
 * minute, in the phone's 12- or 24-hour clock ("10 PM" is one row of the hour wheel, so half a day can't
 * be picked by mistake). A tap outside keeps the time showing. Attach `ref` to the field; call `open`.
 */
export function useClockPopover() {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const popover = useOpenPopover();
  const keyboardsGone = useKeyboardsGone();
  const is24 = useIs24Hour();
  const t = useTheme();

  const open = async (o: ClockPopoverOptions) => {
    await keyboardsGone();
    ref.current?.measureInWindow((x, y, width, height) => {
      const start = clockSec(o.value || o.start);
      const dial = createDialCapture({ start, maxSec: LAST, units: ['hours', 'minutes'] });
      const Wheel = captureFlatList(dial, WHEEL_ROW, WHEEL_PAD, rowAtOffset);
      const panelW = Math.max(LEAST_W, width);
      let cleared = false;
      o.onOpen();
      popover({
        anchor: { x, y, width, height },
        ...wheelPanelSize(panelW, !!o.onClear),
        field: true,
        onClose: () => {
          const shown = secClock(dial.freeze());
          o.onClose();
          if (!cleared && shown !== o.value) o.onCommit(shown);
        },
        render: (close) => (
          <WheelPanel
            width={panelW}
            clearLabel={o.onClear ? o.clearLabel : undefined}
            onClear={() => {
              cleared = true;
              close(o.onClear);
            }}
          >
            <TimerPicker
              FlatList={Wheel}
              initialValue={splitSec(start)}
              pickerFeedback={dialTick}
              hideSeconds
              use12HourPicker={!is24}
              padHoursWithZero={is24}
              padMinutesWithZero
              padWithNItems={WHEEL_PAD}
              disableInfiniteScroll
              repeatHourNumbersNTimes={1}
              repeatMinuteNumbersNTimes={1}
              hourLabel=""
              minuteLabel=""
              onDurationChange={(d) => dial.settled({ hours: d.hours, minutes: d.minutes, seconds: 0 })}
              styles={wheelStyles(t, { columnWidth: is24 ? 64 : { hours: 88, minutes: 64 } })}
            />
          </WheelPanel>
        ),
      });
    });
  };

  return { ref, open };
}
