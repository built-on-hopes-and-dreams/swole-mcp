/**
 * "Fuel and rest" beside a workout (lifestyle 2.9) on the running workout, the recap and a finished
 * workout's page: get_workout_fuel read live on the phone, so food, sleep or a weigh-in an agent logs
 * through MCP shows here as it syncs.
 */
import type { ResolvedUnits } from '@swole/shared';
import { useQuery } from '../../data/query';
import { useTheme } from '../../theme/ThemeProvider';
import { Skeleton } from '../../ui/Skeleton';
import { useUserScope } from '../../user/UserScope';
import { useDietUnits, useHideNumbers } from '../diet/hooks';
import { FuelAndRest } from './FuelAndRest';

/** The strip for a workout's times, read live; a skeleton for the first read (ADR 0044). */
export function FuelStrip({ startedAt, endedAt, units }: { startedAt: string; endedAt: string | null; units: ResolvedUnits }) {
  const { engine } = useUserScope();
  const diet = useDietUnits();
  const hide = useHideNumbers();
  const fuel = useQuery(engine, 'get_workout_fuel', { startedAt, endedAt }).data;
  const t = useTheme();
  return fuel ? <FuelAndRest fuel={fuel} units={units} diet={diet} hide={hide} running={endedAt == null} /> : <Skeleton width="100%" height={t.size.chartSmall} />;
}
