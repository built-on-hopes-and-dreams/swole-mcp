import type { SwoleGptAmounts, SwoleGptMeal } from '@swole/shared';

const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
export const dayWords = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en', { ...DAY, timeZone: 'UTC' });
export const timeWords = (iso: string) => new Date(iso).toLocaleString('en', { ...DAY, hour: 'numeric', minute: '2-digit' });
export const spanWords = (from: string | null, to: string | null) => (from === null || to === null ? null : from === to ? dayWords(from) : `${dayWords(from)} to ${dayWords(to)}`);
/** "Asia/Ho_Chi_Minh" → "Ho Chi Minh, Asia"; "Etc/UTC" is no place, so it is "UTC". */
export const zoneWords = (zone: string) => zone.replace(/^Etc\//, '').replaceAll('_', ' ').split('/').reverse().join(', ');
export const MEAL_NAMES: Record<SwoleGptMeal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snacks: 'Snacks' };

const NAMES: Record<keyof SwoleGptAmounts, string> = { workouts: 'Workouts', templates: 'Templates', routines: 'Routines', exercises: 'Your own exercises', foods: 'Your own foods', entries: 'Foods logged', weights: 'Weigh-ins' };
/** What there is of each kind; one with none isn't named. */
export const amountRows = (a: SwoleGptAmounts) => (Object.keys(NAMES) as (keyof SwoleGptAmounts)[]).flatMap((k) => (a[k] ? [{ key: k, name: NAMES[k], count: a[k].toLocaleString('en') }] : []));
