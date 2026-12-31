import { REMINDER_KINDS } from '@swole/shared';
import { useUserScope } from '../../user/UserScope';
import { quiet } from '../diet/actions';
import { useLifestyleSettings } from '../diet/hooks';
import { askForNotifications } from './permission';
import { ReminderRow } from './ReminderRow';

const LABEL: Record<(typeof REMINDER_KINDS)[number], string> = { weigh_in: 'Weigh-in reminder', sleep_checkin: 'Morning check-in reminder', daily_stack: 'Daily stack reminder' };

/** One of the lifestyle's reminders (X-11), on the page of what it is about (ADR 0109): its switch and, while on, its time. */
export function LifestyleReminder({ kind }: { kind: (typeof REMINDER_KINDS)[number] }) {
  const { engine } = useUserScope();
  const s = useLifestyleSettings();
  if (!s) return null;
  return (
    <ReminderRow
      kind={kind}
      label={LABEL[kind]}
      setting={s.reminders.find((x) => x.kind === kind)}
      onChange={(next) => {
        // Turning one on is the moment to ask for notifications (once; a no is respected).
        if (next.enabled) void askForNotifications();
        void quiet(engine, 'update_lifestyle_settings', { reminders: [...s.reminders.filter((x) => x.kind !== kind), next] });
      }}
    />
  );
}
