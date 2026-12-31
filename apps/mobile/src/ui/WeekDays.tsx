import { Pressable, View } from 'react-native';
import { WEEKDAYS, type GlyphSlot, type Weekday } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { accentFill } from './energy';
import { FIXED_TEXT_MAX } from './cellSize';
import { Body } from './Text';

const NAMES: Record<Weekday, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const MOST = 44;

/**
 * The seven days of a week in one row, Monday first. `on`: lit. Round switches, or with `holds` (what a day has) taller, its icon
 * under its letter; with `opens` too, a day is a button to what it has and not a switch.
 */
export function WeekDays({ on, holds, opens = false, of, onPress }: {
  on: (d: Weekday) => boolean;
  holds?: (d: Weekday) => { says: string; glyph: GlyphSlot | null };
  opens?: boolean;
  /** What the days are for, for a screen reader. */
  of: string;
  onPress: (d: Weekday) => void;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space.xs }}>
      {WEEKDAYS.map((d) => {
        const lit = on(d);
        const has = holds?.(d);
        return (
          <Pressable
            key={d}
            accessibilityRole={opens ? 'button' : 'switch'}
            accessibilityState={opens ? undefined : { checked: lit }}
            accessibilityLabel={[of, NAMES[d], has?.says].filter(Boolean).join(', ')}
            onPress={() => onPress(d)}
            hitSlop={{ top: t.space.xs, bottom: t.space.xs }}
            style={({ pressed }) => [
              { flex: 1, maxWidth: MOST, aspectRatio: has ? 0.68 : 1, borderRadius: t.radius.pill, alignItems: 'center', justifyContent: 'center', gap: t.space.xs },
              lit ? accentFill(t, pressed) : { backgroundColor: pressed ? t.colors.line : t.colors.raised },
            ]}
          >
            <Body weight="700" maxFontSizeMultiplier={FIXED_TEXT_MAX} tone={lit ? 'onAccent' : 'ink'}>
              {NAMES[d][0]}
            </Body>
            {has ? <View style={{ height: 16, justifyContent: 'center' }}>{has.glyph ? <Glyph name={has.glyph} size={16} color={lit ? t.colors.onAccent : t.colors.inkMuted} /> : null}</View> : null}
          </Pressable>
        );
      })}
    </View>
  );
}
