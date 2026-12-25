import { addDays } from '@swole/shared';
import { useDialog } from '../../ui/dialog/DialogHost';
import { PeriodHeader } from '../../ui/PeriodHeader';
import { useUserScope } from '../../user/UserScope';
import { CalendarSheet } from './CalendarSheet';
import { dayTitle, pickDay, today } from './days';

/**
 * The day the Lifestyle screens show (X-2): its name opens a calendar, the arrows go a day back and forward
 * (never past today: nothing is logged ahead), and Today shows on any other day.
 */
export function DayHeader({ day }: { day: string }) {
  const dialog = useDialog();
  const { engine } = useUserScope();
  const now = today();
  const isToday = day >= now;
  return (
    <PeriodHeader
      title={dayTitle(day)}
      titleHint="Pick a day"
      onTitle={() => dialog.sheet((close) => <CalendarSheet engine={engine} day={day} onPick={(d) => close(() => pickDay(d))} />)}
      home={{ label: 'Today', shown: !isToday, onPress: () => pickDay(now) }}
      back={{ label: 'Day before', onPress: () => pickDay(addDays(day, -1)) }}
      next={{ label: 'Day after', disabled: isToday, onPress: () => pickDay(addDays(day, 1)) }}
    />
  );
}
