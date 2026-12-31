import { UNITS, fromSI, weekOf, type ProfileView, type ResolvedUnits } from '@swole/shared';
import { Label } from '../../ui/Text';
import { countOf } from './present';

/** This week on someone's profile, in a line. Weeks kept from before the weekend show nothing: they aren't this one. */
export function WeekLine({ stats, units, now }: { stats: NonNullable<ProfileView['stats']>; units: ResolvedUnits; now: Date }) {
  const week = weekOf(stats, now, -now.getTimezoneOffset());
  if (!week) return null;
  return <Label>{`This week: ${countOf(week.sessions, 'workout')} · ${countOf(week.sets, 'set')} · ${Math.round(fromSI(units.load, week.volumeKg)).toLocaleString('en')} ${UNITS[units.load].symbol}`}</Label>;
}
