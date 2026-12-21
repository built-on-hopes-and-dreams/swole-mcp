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
  meal_logging: 'In the evening, unless the day is marked complete.',
  sleep_checkin: 'After waking, unless you already checked in.',
  daily_stack: 'Names the stacks you haven’t logged that day; stacks that log themselves need none.',
};

/**
 * One lifestyle reminder in Profile, Lifestyle (X-11): its switch and, while on, its time (typed as
 * HH:MM, ADR 0055). Turning one on starts it at REMINDERS.defaultTimes unless it had a time; a time
 * saves when the field is left with a valid one. `onChange` gets the whole setting.
 */
export function ReminderRow({ kind, label, setting, onChange }: { kind: ReminderKind; label: string; setting: ReminderSetting | undefined; onChange: (next: ReminderSetting) => void }) {
  const t = useTheme();
  const on = !!setting?.enabled;
  const time = setting?.localTime ?? REMINDERS.defaultTimes[kind];
  const [typed, setTyped] = useState(time);
  useEffect(() => setTyped(time), [time]);
  const valid = CLOCK_TIME.test(typed);
  return (
    <View style={{ gap: t.space.xs }}>
      <ToggleRow label={label} detail={DETAIL[kind]} checked={on} onToggle={() => onChange({ kind, enabled: !on, localTime: time })} />
      {on ? (
        <Field
          label={`${label} time`}
          value={typed}
          onChangeText={setTyped}
          onBlur={() => valid && typed !== time && onChange({ kind, enabled: true, localTime: typed })}
          maxLength={5}
          keyboardType="numbers-and-punctuation"
          error={valid ? null : 'A time like 07:30'}
        />
      ) : null}
    </View>
  );
}
