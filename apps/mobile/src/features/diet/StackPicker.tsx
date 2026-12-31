import { router } from 'expo-router';
import { View } from 'react-native';
import type { DailyStack } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { useLocal } from '../../data/hooks';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { NavList, NavRow } from '../../ui/NavRow';
import { SheetTitle } from '../../ui/SheetTitle';
import { Body } from '../../ui/Text';
import { logStack } from './actions';

export const STACK_TABLES = ['daily_stacks', 'daily_stack_items', 'food_entries'] as const;

/** What a stack's row says: how many items, and whether they are logged. */
export const stackLine = (s: DailyStack, logged: ReadonlySet<string>) => (logged.has(s.id) ? 'Logged today' : `${s.items.length} ${s.items.length === 1 ? 'item' : 'items'}`);

/** The user's daily stacks, and which of them are logged on a day (their entries carry the stack). */
export function useStacks(engine: Engine, day: string) {
  return useLocal(
    engine,
    STACK_TABLES,
    () => {
      const stacks = engine.aggregates('daily_stack', { archived_at: null }, [['name', 'asc']]).map((x) => x.value);
      const logged = new Set(engine.sql.getAllSync<{ stack_id: string }>('SELECT DISTINCT stack_id FROM main.food_entries WHERE owner_id = ? AND day = ? AND stack_id IS NOT NULL', engine.owner, day).map((r) => r.stack_id));
      return { stacks, logged };
    },
    [day],
  );
}

/**
 * A daily stack in one tap (D-11): each stack logs every item on the day; one logged already says so
 * (logging it again adds nothing). Manage opens the stacks screen. A sheet: the engine comes in.
 */
export function StackPicker({ engine, day, close }: { engine: Engine; day: string; close: (after?: () => void) => void }) {
  const t = useTheme();
  const { stacks, logged } = useStacks(engine, day);
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle glyph="layers" kicker="Daily stacks" title="Log a stack" />
      {stacks.length ? (
        <NavList>
          {stacks.map((s) => (
            <NavRow
              key={s.id}
              badge="layers" title={s.name}
              detail={`${stackLine(s, logged)}${s.autoLog && !logged.has(s.id) ? ' · logs itself' : ''}`}
              onPress={() => close(() => void logStack(engine, s, day))}
            />
          ))}
        </NavList>
      ) : (
        <Body tone="muted">No stacks yet. A stack is a set of items you take every day, logged with one tap.</Body>
      )}
      <GhostButton label={stacks.length ? 'Manage stacks' : 'Make a stack'} onPress={() => close(() => router.push('/diet/stacks'))} />
    </View>
  );
}
