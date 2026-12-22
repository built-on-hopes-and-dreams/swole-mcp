import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { REMINDERS, type ReminderKind } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Field } from '../../ui/Field';
import { ToggleRow } from '../../ui/ToggleRow';
import { CLOCK_TIME } from '../lifestyle/time';

export interface ReminderSetting {
  kind: string;
  enabled: boolean;
  localTime: string | null;
}

const DETAIL: Record<ReminderKind, string> = {
  weigh_in: 'Each morning, unless you already weighed in.',
  sleep_checkin: 'After waking, unless you already checked in.',
  daily_stack: 'Names the stacks you haven’t logged that day; stacks that log themselves need none.',
};

/**
 * One timed reminder's switch and, while on, its time (typed as HH:MM, ADR 0055). Turning it on starts
 * at its time, else `startTime`; with neither, the time field opens empty and the reminder comes on
 * once a valid time is typed and the field is left. A changed time saves when the field is left.
 */
export function TimedReminder({
  label,
  detail,
  enabled,
  time,
  startTime,
  onChange,
}: {
  label: string;
  detail: string;
  enabled: boolean;
  time: string | null;
  startTime: string | null;
  onChange: (next: { enabled: boolean; localTime: string | null }) => void;
}) {
  const t = useTheme();
  const [picking, setPicking] = useState(false);
  const shown = time ?? startTime ?? '';
  const [typed, setTyped] = useState(shown);
  useEffect(() => setTyped(shown), [shown]);
  const valid = CLOCK_TIME.test(typed);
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
    <View style={{ gap: t.space.xs }}>
      <ToggleRow label={label} detail={detail} checked={on} onToggle={toggle} />
      {on ? (
        <Field
          label={`${label} time`}
          value={typed}
          onChangeText={setTyped}
          onBlur={() => {
            if (!valid || (enabled && typed === time)) return;
            setPicking(false);
            onChange({ enabled: true, localTime: typed });
          }}
          placeholder="13:00"
          maxLength={5}
          keyboardType="numbers-and-punctuation"
          error={valid || (picking && !typed) ? null : 'A time like 07:30'}
        />
      ) : null}
    </View>
  );
}

/**
 * One lifestyle reminder kind in Profile, Lifestyle (X-11). Turning one on starts it at
 * REMINDERS.defaultTimes unless it had a time. `onChange` gets the whole setting.
 */
export function ReminderRow({ kind, label, setting, onChange }: { kind: ReminderKind; label: string; setting: ReminderSetting | undefined; onChange: (next: ReminderSetting) => void }) {
  return (
    <TimedReminder
      label={label}
      detail={DETAIL[kind]}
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
      label={slot.name}
      detail={`Log ${slot.name}, unless it already has food or the day is complete.`}
      enabled={slot.reminderTime != null}
      time={slot.reminderTime}
      startTime={slot.usualTime}
      onChange={(n) => onChange(n.enabled ? n.localTime : null)}
    />
  );
}
