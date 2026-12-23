/** A clock time "HH:MM" (how it is always stored and compared) as a phone set to a 24- or a 12-hour clock shows it: "22:30", "10:30 PM". */
export function clockLabel(hhmm: string, h24: boolean): string {
  if (h24) return hhmm;
  const h = Number(hhmm.slice(0, 2));
  return `${h % 12 || 12}:${hhmm.slice(3, 5)} ${h < 12 ? 'AM' : 'PM'}`;
}
