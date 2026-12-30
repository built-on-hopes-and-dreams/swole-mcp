import { PickField } from './PickField';
import { useClock } from '../lib/clock';
import { useClockPopover } from './duration/ClockPopover';

/**
 * A clock time (ADR 0063), the one way the app takes one: a tap opens the clock wheels on the field, so
 * it always holds a real time or none, never text. Values are "HH:MM"; it shows and picks them in the
 * phone's 12- or 24-hour clock. `optional` times can be cleared.
 */
export function TimeField({
  label,
  value,
  onChange,
  start,
  optional,
  error,
}: {
  label: string;
  /** "HH:MM", or '' for none. */
  value: string;
  onChange: (hhmm: string) => void;
  /** Where the wheels start when there is no time yet. */
  start: string;
  optional?: boolean;
  error?: string | null;
}) {
  const clock = useClock();
  const popover = useClockPopover();
  return (
    <PickField
      label={label}
      error={error}
      shown={value ? clock(value) : optional ? 'None' : 'Choose'}
      empty={!value}
      boxRef={popover.ref}
      onOpen={(covered) =>
        void popover.open({
          value,
          start,
          onCommit: onChange,
          onOpen: () => covered(true),
          onClose: () => covered(false),
          onClear: optional ? () => onChange('') : undefined,
          clearLabel: 'No time',
        })
      }
    />
  );
}
