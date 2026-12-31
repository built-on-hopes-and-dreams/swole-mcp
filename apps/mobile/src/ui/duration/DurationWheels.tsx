import type { ComponentProps, RefObject } from 'react';
import { TimerPicker, type TimerPickerRef } from 'react-native-timer-picker';
import { splitSec, wheelsBackTo, type createDialCapture } from './dialCapture';
import { dialTick } from './WheelPanel';

/** Hours (from an hour up), minutes and seconds (unless the step is a minute) on wheels, never past `maxSec`. What shows goes to `dial`. */
export function DurationWheels({ picker, dial, list, start, maxSec, secondStep, rows, labels, styles }: {
  picker: RefObject<TimerPickerRef | null>;
  dial: ReturnType<typeof createDialCapture>;
  list: ComponentProps<typeof TimerPicker>['FlatList'];
  start: number;
  maxSec: number;
  secondStep: number;
  /** Rows shown above and below the chosen one. */
  rows: number;
  /** Written beside each wheel's number. Without them the units are named elsewhere. */
  labels?: { hour: string; minute: string; second: string };
  styles: ComponentProps<typeof TimerPicker>['styles'];
}) {
  const hours = maxSec >= 3600;
  return (
    <TimerPicker
      ref={picker}
      FlatList={list}
      initialValue={splitSec(start)}
      pickerFeedback={dialTick}
      hideHours={!hours}
      // Two digits like the rest where a unit stands over them, so both have one middle.
      padHoursWithZero={!labels}
      maximumHours={hours ? Math.floor(maxSec / 3600) : undefined}
      maximumMinutes={hours ? 59 : Math.floor(maxSec / 60)}
      hideSeconds={secondStep >= 60}
      secondInterval={secondStep >= 60 ? 1 : secondStep}
      padWithNItems={rows}
      disableInfiniteScroll
      // Without these the lists still repeat (×3/×7) and wrap visually, e.g. "2" above "0".
      repeatHourNumbersNTimes={1}
      repeatMinuteNumbersNTimes={1}
      repeatSecondNumbersNTimes={1}
      hourLabel={labels?.hour ?? ''}
      minuteLabel={labels?.minute ?? ''}
      secondLabel={labels?.second ?? ''}
      onDurationChange={(d) => {
        dial.settled({ hours: d.hours, minutes: d.minutes, seconds: d.seconds });
        const back = wheelsBackTo(d, maxSec);
        if (back) picker.current?.setValue(back, { animated: true });
      }}
      styles={styles}
    />
  );
}
