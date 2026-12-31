import { DurationWheels } from './DurationWheels';
import { useRef, type ComponentRef } from 'react';
import type { View } from 'react-native';
import { type TimerPickerRef } from 'react-native-timer-picker';
import { useTheme } from '../../theme/ThemeProvider';
import { useKeyboardsGone } from '../keyboard/useKeyboardsGone';
import { useOpenPopover } from '../picker/PickerHost';
import { createDialCapture, toCommit } from './dialCapture';
import { captureFlatList } from './captureFlatList';
import { UNIT_HANG, WHEEL_PAD, WHEEL_ROW, WheelPanel, wheelPanelSize, wheelStyles } from './WheelPanel';

export interface DurationPopoverOptions {
  value: number | undefined;
  /** Used as the start when there is no value yet. */
  fallback: number;
  maxSec: number;
  /** 60: hours and minutes alone. */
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
      const dial = createDialCapture({ start, maxSec: o.maxSec, units: (o.secondStep ?? 1) >= 60 ? ['hours', 'minutes'] : undefined });
      const Wheel = captureFlatList(dial, WHEEL_ROW, WHEEL_PAD);
      let cleared = false;
      const picker: { current: TimerPickerRef | null } = { current: null };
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
            <DurationWheels picker={picker} dial={dial} list={Wheel} start={start} maxSec={o.maxSec} secondStep={o.secondStep ?? 1} rows={WHEEL_PAD} labels={{ hour: 'h', minute: 'm', second: 's' }} styles={wheelStyles(t, { columnWidth: hours ? 76 : 80, hang: UNIT_HANG })} />
          </WheelPanel>
        ),
      });
    });
  };

  return { ref, open };
}
