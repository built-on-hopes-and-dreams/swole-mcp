import { Pressable, View } from 'react-native';
import { WEEKDAYS, type Weekday } from '@swole/shared';
import { useTheme } from '../theme/ThemeProvider';
import { accentFill } from './energy';
import { FIXED_TEXT_MAX } from './cellSize';
import { Body } from './Text';

const NAMES: Record<Weekday, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const MOST = 44;

/** The seven days of a week as round switches in one row, Monday first. `on`: lit; `taken`: the row that has it, and a tap brings it here. `off`: can't be pressed. */
export function WeekDays({ on, taken, off, of, onPress }: { on: (d: Weekday) => boolean; taken?: (d: Weekday) => string | null; off?: (d: Weekday) => boolean; /** What the days are for, for a screen reader. */ of: string; onPress: (d: Weekday) => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space.xs }}>
      {WEEKDAYS.map((d) => {
        const lit = on(d);
        const other = lit ? null : (taken?.(d) ?? null);
        const still = off?.(d) ?? false;
        return (
          <Pressable
            key={d}
            accessibilityRole="switch"
            accessibilityState={{ checked: lit, disabled: still }}
            disabled={still}
            accessibilityLabel={[of, NAMES[d], other && `now ${other}`].filter(Boolean).join(', ')}
            onPress={() => onPress(d)}
            hitSlop={{ top: t.space.xs, bottom: t.space.xs }}
            style={({ pressed }) => [
              { flex: 1, maxWidth: MOST, aspectRatio: 1, borderRadius: t.radius.pill, alignItems: 'center', justifyContent: 'center' },
              lit ? accentFill(t, pressed) : { backgroundColor: pressed ? t.colors.line : t.colors.raised },
            ]}
          >
            <Body weight="700" maxFontSizeMultiplier={FIXED_TEXT_MAX} tone={lit ? 'onAccent' : other ? 'muted' : 'ink'} style={still ? { opacity: t.effects.faded } : undefined}>
              {NAMES[d][0]}
            </Body>
          </Pressable>
        );
      })}
    </View>
  );
}
