import { Pressable, View } from 'react-native';
import { addDays } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { IconButton } from '../../ui/IconButton';
import { Body } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useDialog } from '../../ui/dialog/DialogHost';
import { useUserScope } from '../../user/UserScope';
import { CalendarSheet } from './CalendarSheet';
import { dayTitle, pickDay, today } from './days';

/**
 * The day the Lifestyle screens show (X-2): arrows a day back and forward (never past today: nothing
 * is logged ahead), Today, and the day's name opening a calendar. Nothing here scrolls sideways:
 * sideways swipes belong to the tab pager (lifestyle 2.10).
 */
export function DayHeader({ day }: { day: string }) {
  const t = useTheme();
  const dialog = useDialog();
  const { engine } = useUserScope();
  const now = today();
  const isToday = day >= now;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
      <IconButton glyph="arrow.back" accessibilityLabel="Day before" onPress={() => pickDay(addDays(day, -1))} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${dayTitle(day)}. Pick a day`}
        onPress={() => dialog.sheet((close) => <CalendarSheet engine={engine} day={day} onPick={(d) => close(() => pickDay(d))} />)}
        style={{ flex: 1, alignItems: 'center' }}
        hitSlop={8}
      >
        <Body weight="700">{dayTitle(day)}</Body>
      </Pressable>
      <IconButton glyph="arrow.forward" accessibilityLabel="Day after" disabled={isToday} onPress={() => pickDay(addDays(day, 1))} />
      {isToday ? null : <TextButton label="Today" onPress={() => pickDay(now)} />}
    </View>
  );
}

