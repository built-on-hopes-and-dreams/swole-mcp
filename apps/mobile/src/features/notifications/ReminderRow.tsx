import { useState } from 'react';
import { REMINDERS, type ReminderKind } from '@swole/shared';
import { TimeField } from '../../ui/TimeField';
import { ToggleRow } from '../../ui/ToggleRow';

export interface ReminderSetting {
  kind: string;
  enabled: boolean;
  localTime: string | null;
}

/**
 * One timed reminder's switch and, while on, its time (`TimeField`, ADR 0063). Turning it on starts
 * at its time, else `startTime`; with neither, the time field shows empty and the reminder comes on
 * once a time is picked. A changed time saves when it is picked.
 */
export function TimedReminder({
  label,
  enabled,
  time,
  startTime,
  onChange,
}: {
  label: string;
  enabled: boolean;
  time: string | null;
  startTime: string | null;
  onChange: (next: { enabled: boolean; localTime: string | null }) => void;
}) {
  const [picking, setPicking] = useState(false);
  const shown = time ?? startTime ?? '';
  const on = enabled || picking;
  const toggle = () => {
    if (on) {
      setPicking(false);
      if (enabled) onChange({ enabled: false, localTime: time });
      return;
    }
    const start = time ?? startTime;
    if (start) onChange({ enabled: true, localTime: start });
    else setPicking(true);
  };
  return (
    <>
      <ToggleRow label={label} checked={on} onToggle={toggle} />
      {on ? (
        <TimeField
          label="Time"
          value={shown}
          onChange={(localTime) => {
            setPicking(false);
            onChange({ enabled: true, localTime });
          }}
          start="13:00"
        />
      ) : null}
    </>
  );
}

/**
 * One lifestyle reminder kind (X-11), on the page of its subject. Turning one on starts it at
 * REMINDERS.defaultTimes unless it had a time. `onChange` gets the whole setting.
 */
export function ReminderRow({ kind, label, setting, onChange }: { kind: ReminderKind; label: string; setting: ReminderSetting | undefined; onChange: (next: ReminderSetting) => void }) {
  return (
    <TimedReminder
      label={label}
      enabled={!!setting?.enabled}
      time={setting?.localTime ?? null}
      startTime={REMINDERS.defaultTimes[kind]}
      onChange={(n) => onChange({ kind, ...n })}
    />
  );
}

/**
 * A meal slot's meal-logging reminder (X-11): one per slot, at its own time, starting at the slot's
 * usual time; it skips a day once that slot has food or the day is complete.
 */
export function MealReminderRow({ slot, onChange }: { slot: { id: string; name: string; usualTime: string | null; reminderTime: string | null }; onChange: (reminderTime: string | null) => void }) {
  return (
    <TimedReminder
      label="Remind me to log it"
      enabled={slot.reminderTime != null}
      time={slot.reminderTime}
      startTime={slot.usualTime}
      onChange={(n) => onChange(n.enabled ? n.localTime : null)}
    />
  );
}
