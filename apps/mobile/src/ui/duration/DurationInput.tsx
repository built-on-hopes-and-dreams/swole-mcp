import { DurationWheels } from './DurationWheels';
import { WheelBand, wheelStyles } from './WheelPanel';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { type TimerPickerRef } from 'react-native-timer-picker';
import { useTheme } from '../../theme/ThemeProvider';
import { FIXED_TEXT_MAX } from '../cellSize';
import { ChipGrid } from '../ChipGrid';
import { Label } from '../Text';
import { formatDuration } from './format';
import { createDialCapture, splitSec } from './dialCapture';
import { captureFlatList } from './captureFlatList';

const ROW = 52;
const PAD = 1;
/** Between a unit and its wheel. */
const UNITS_GAP = 4;

/**
 * Pick any duration on minute/second wheels (hours appear when `maxSec` ≥ 1 h), with optional quick picks. Value is whole
 * seconds. The wheels share the width there is, each under its unit, so nothing can stand past an edge on any phone.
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
}: {
  value: number;
  onChange: (sec: number) => void;
  /** Largest pickable duration. ≥ 3600 adds an hours wheel. */
  maxSec?: number;
  /** Seconds wheel step (5 → 0, 5, 10…). */
  secondStep?: number;
  /** Quick picks shown as buttons under the wheels. */
  presets?: readonly number[];
}) {
  const t = useTheme();
  const ref = useRef<TimerPickerRef>(null);
  const latest = useRef(onChange);
  latest.current = onChange;
  // Reports every step as it shows, mid-fling too, so whatever closes the sheet (Start, Save, a tap
  // outside) gets the number on screen at that moment, not the last settled one.
  const [dial] = useState(() => createDialCapture({ start: value, maxSec, onShow: (sec) => latest.current(sec) }));
  const [Wheel] = useState(() => captureFlatList(dial, ROW, PAD));
  const [initial] = useState(value);

  const pick = (sec: number) => {
    // At once: wheels on their way would report every step they pass, and Start takes what shows.
    ref.current?.setValue(splitSec(sec), { animated: false });
    onChange(sec);
  };

  const units = maxSec >= 3600 ? ['h', 'min', 'sec'] : ['min', 'sec'];
  return (
    <View style={{ gap: t.space.md }}>
      <View style={{ gap: UNITS_GAP }}>
        <View style={{ flexDirection: 'row' }}>
          {units.map((u) => (
            <Label key={u} numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ flex: 1, textAlign: 'center', fontWeight: '700' }}>{u}</Label>
          ))}
        </View>
        <View>
          <WheelBand top={ROW * PAD} height={ROW} />
          <DurationWheels picker={ref} dial={dial} list={Wheel} start={initial} maxSec={maxSec} secondStep={secondStep} rows={PAD} styles={wheelStyles(t, { row: ROW, font: 44 })} />
        </View>
      </View>
      {presets?.length ? <ChipGrid chips={presets.map((sec) => ({ key: String(sec), label: formatDuration(sec), active: sec === value, accessibilityState: { selected: sec === value }, onPress: () => pick(sec) }))} /> : null}
    </View>
  );
}
