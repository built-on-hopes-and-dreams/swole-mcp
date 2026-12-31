/**
 * Every date of the dashboard's calendar stands under its own weekday, seven to a row, at every width a screen zoom gives a phone and at
 * three text sizes, several months back (at 384 dp the seventh day once dropped to the next row).
 *   node scripts/device/calendar.mjs <folder for the pictures>
 */
import { density, densityFor, find, go, picture, scrollTo, seen, sized, tap, use, wait } from './phone.mjs';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DATE = /^(?:Today, )?(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{1,2} [A-Z][a-z]{2}/;
/** Phones from the narrowest a zoom makes to the widest, and the odd ones between. */
const WIDTHS = [288, 300, 309, 320, 331, 345, 353, 360, 367, 375, 384, 393, 411, 432, 455];

const faults = [];
/** What is wrong with the month on the screen. */
function wrong() {
  const days = seen().filter((n) => n.kind.includes('Button') && DATE.test(n.says));
  const out = [];
  if (days.length % 7 || days.length < 28 || days.length > 42) out.push(`${days.length} days: no whole weeks of a month`);
  const left = Math.min(...days.map((n) => n.x0));
  const wide = (Math.max(...days.map((n) => n.x1)) - left) / 7;
  for (const n of days) {
    const column = Math.floor((n.x - left) / wide);
    const own = DAYS.indexOf(n.says.match(DATE)[1]);
    if (column !== own) out.push(`${n.says.slice(0, 24)} stands under ${DAYS[column]}`);
  }
  const rows = new Set(days.map((n) => n.y0)).size;
  if (rows !== days.length / 7) out.push(`${rows} rows for ${days.length} days`);
  return out;
}

await use(async () => {
  const own = density();
  try {
    for (const [i, dp] of WIDTHS.entries()) {
      const text = ['1.0', '1.3', '0.85'][i % 3];
      await sized(densityFor(dp), text);
      go('/');
      await wait(1500);
      const back = await scrollTo(/^Month before$/, 0.3, 0.35);
      const now = wrong();
      console.log(`${now.length ? 'FAULT' : 'ok'}: ${dp} dp, text ${text}: ${now.slice(0, 4).join('; ') || 'every date under its weekday'}`);
      if (now.length || dp === 384) picture(`calendar-${dp}`);
      faults.push(...now.map((x) => `${dp} dp: ${x}`));
      if (dp !== 384) continue;
      for (let m = 0; m < 3; m++) {
        tap(back);
        await wait(1500);
        const next = wrong();
        console.log(`${next.length ? 'FAULT' : 'ok'}: ${dp} dp, ${m + 1} months back`);
        faults.push(...next.map((x) => `${dp} dp, ${m + 1} months back: ${x}`));
      }
    }
  } finally {
    await sized(own, '1.0');
  }
  if (faults.length) throw new Error(`the calendar is wrong:\n${faults.slice(0, 20).join('\n')}`);
});
