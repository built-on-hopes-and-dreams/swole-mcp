import { PickField } from './PickField';
import { useDurationPopover } from './duration/DurationPopover';
import { formatDuration } from './duration/format';

/**
 * A length of time in a form (ADR 0063): a tap opens the wheels on the field, so it always holds a real
 * length or none, never text. `none` names the empty state and makes it clearable ("No goal").
 */
export function DurationField({
  label,
  value,
  onChange,
  start,
  maxSec,
  none,
  error,
  hint,
  about,
  step,
  trailing,
  format = formatDuration,
}: {
  label: string;
  value: number | null;
  onChange: (sec: number | null) => void;
  /** Where the wheels start when there is none yet. */
  start: number;
  maxSec: number;
  none?: string;
  error?: string | null;
  hint?: string;
  about?: string;
  /** The seconds wheel's step. */
  step?: number;
  /** Its name is long: the time stands at the row's end (ui/FieldFrame). */
  trailing?: boolean;
  /** A rest reads in minutes and seconds alone, as in the set column. */
  format?: (sec: number) => string;
}) {
  const popover = useDurationPopover();
  return (
    <PickField
      label={label}
      about={about}
      hint={hint}
      error={error}
      trailing={trailing}
      shown={value === null ? (none ?? 'Choose') : format(value)}
      empty={value === null}
      boxRef={popover.ref}
      onOpen={(covered) => {
        covered(true);
        void popover.open({
          value: value ?? undefined,
          fallback: start,
          maxSec,
          secondStep: step,
          onCommit: (sec) => onChange(sec > 0 ? sec : null),
          onClose: () => covered(false),
          onClear: none ? () => value !== null && onChange(null) : undefined,
          clearLabel: none,
          field: true,
        });
      }}
    />
  );
}
