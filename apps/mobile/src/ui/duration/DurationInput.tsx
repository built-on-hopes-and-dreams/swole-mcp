import { dialTick, wheelStyles } from './WheelPanel';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { TimerPicker, type TimerPickerRef } from 'react-native-timer-picker';
import { useTheme } from '../../theme/ThemeProvider';
import { Chip } from '../Chip';
import { formatDuration } from './format';
import { createDialCapture, splitSec, wheelsBackTo } from './dialCapture';
import { captureFlatList } from './captureFlatList';

const ROW = 52;
const PAD = 1;

/**
 * Pick any duration on minute/second wheels (hours appear when `maxSec` ≥ 1 h), with optional
 * quick-pick chips. Value is whole seconds. One input for rest times, countdowns, anything timed.
 *
 * Wheels are react-native-timer-picker (themed here), on gesture-handler's FlatList so they
 * scroll inside sheets: https://github.com/troberts-28/react-native-timer-picker
 */
export function DurationInput({
  value,
  onChange,
  maxSec = 59 * 60 + 59,
  secondStep = 5,
  presets,
  background,
}: {
  value: number;
  onChange: (sec: number) => void;
  /** Largest pickable duration. ≥ 3600 adds an hours wheel. */
  maxSec?: number;
  /** Seconds wheel step (5 → 0, 5, 10…). */
  secondStep?: number;
  /** Quick picks shown as chips under the wheels. */
  presets?: readonly number[];
  /** Colour behind the wheels; defaults to the sheet surface. */
  background?: string;
}) {
  const t = useTheme();
  const ref = useRef<TimerPickerRef>(null);
  const hours = maxSec >= 3600;
  const bg = background ?? t.colors.surface;
  const latest = useRef(onChange);
  latest.current = onChange;
  // Reports every step as it shows, mid-fling too, so whatever closes the sheet (Start, Save, a tap
  // outside) gets the number on screen at that moment, not the last settled one.
  const [dial] = useState(() => createDialCapture({ start: value, maxSec, onShow: (sec) => latest.current(sec) }));
  const [Wheel] = useState(() => captureFlatList(dial, ROW, PAD));
  const [initial] = useState(() => splitSec(value));

  const pick = (sec: number) => {
    ref.current?.setValue(splitSec(sec), { animated: true });
    onChange(sec);
  };

  return (
    <View style={{ gap: t.space.md }}>
      <View style={{ alignItems: 'center' }}>
        <TimerPicker
          ref={ref}
          FlatList={Wheel}
          initialValue={initial}
          pickerFeedback={dialTick}
          hideHours={!hours}
          maximumHours={hours ? Math.floor(maxSec / 3600) : undefined}
          maximumMinutes={hours ? 59 : Math.floor(maxSec / 60)}
          secondInterval={secondStep}
          padWithNItems={PAD}
          disableInfiniteScroll
          // Without these the lists still repeat (×3/×7) and wrap visually, e.g. "2" above "0".
          repeatHourNumbersNTimes={1}
          repeatMinuteNumbersNTimes={1}
          repeatSecondNumbersNTimes={1}
          hourLabel="h"
          minuteLabel="min"
          secondLabel="sec"
          onDurationChange={(d) => {
            dial.settled({ hours: d.hours, minutes: d.minutes, seconds: d.seconds });
            const back = wheelsBackTo(d, maxSec);
            if (back) ref.current?.setValue(back, { animated: true });
          }}
          // Labels hang right of each column; pad the left by one label so the wheels look centred.
          styles={wheelStyles(t, 96, 44, { row: ROW, font: 44, gap: 8, background: bg })}
        />
      </View>
      {presets?.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, justifyContent: 'center' }}>
          {presets.map((sec) => (
            <Chip key={sec} label={formatDuration(sec)} active={sec === value} accessibilityState={{ selected: sec === value }} onPress={() => pick(sec)} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

