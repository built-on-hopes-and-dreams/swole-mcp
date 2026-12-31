/**
 * Every screen at the phone's own settings, screen zoom, text size and bold text, at its top and at its end: no words cut, on each other or
 * crowded, no icon or field's button off its middle, and no empty stretch at a page's end (shape.mjs). A new screen goes in the list here.
 *   node scripts/device/sizes.mjs <folder for the pictures> [the sizes to look at, by name: all of them when left out]
 */
import { density, densityFor, drag, find, go, H, picture, seen, sh, sized, use, W, wait } from './phone.mjs';
import { emptyEnd, wrong } from './shape.mjs';

const TABS = ['/', '/lifestyle', '/progress', '/library', '/network'];
const TABS_OF = /^(Network|Lifestyle|Dashboard|Progress|Library)$/;
/** A profile's parts stand in a row that slides sideways, its last one half off the screen. */
const SLIDES = /^(cut: )?"(Friends|PRs|Posts|Achievements|About)"/;
const PAGES = [
  '/sleep/day', '/sleep/trends', '/sleep/target', '/diet/day', '/diet/log', '/diet/targets', '/diet/trends', '/diet/steps', '/diet/meals', '/diet/stacks', '/diet/cups',
  '/body', '/body/fat', '/body/sites', '/progress/workouts', '/progress/lifts', '/exercise/cat-bench', '/library/exercises', '/library/templates', '/library/routines',
  '/workout/start', '/workout/timers', '/profile', '/profile/account', '/profile/themes', '/profile/training', '/profile/units', '/profile/data', '/profile/lifestyle',
  '/profile/updates', '/profile/agents', '/social/friends', '/social/activity', '/social/leaderboard', '/social/qr', '/social/privacy', '/social/u/checklifter',
];
const SHEETS = ['/sleep/checkin', '/sleep/log', '/body/weigh', '/body/measure', '/diet/quick'];
/** A phone's width with its text size and what its bold text adds: the usual, everything small, everything as large as a phone goes, large text alone. */
const SIZES = [
  { name: 'usual', dp: 384, text: '1.0', bold: 0 },
  { name: 'small', dp: 432, text: '0.85', bold: 0 },
  { name: 'large', dp: 320, text: '1.3', bold: 300 },
  { name: 'text', dp: 360, text: '1.5', bold: 0 },
].filter((x) => !process.argv[3] || process.argv[3].split(',').includes(x.name));

await use(async () => {
  const faults = new Set();
  const own = density();
  let looks = 0;
  const look = async (name, page, at) => {
    looks++;
    let now = seen();
    // The tabs, and a page's title, alone say nothing: a page that is still empty after ten seconds would stay so.
    const says = () => now.filter((n) => n.text.trim() && !TABS_OF.test(n.text)).length > 1;
    for (let i = 0; i < 5 && !says(); i++) {
      await wait(2000);
      now = seen();
    }
    const found = [...(says() ? [] : ['nearly nothing on it']), ...wrong(now).filter((f) => !(page.startsWith('/social/u/') && SLIDES.test(f))), ...(at === 'end' ? emptyEnd(now) : [])];
    for (const f of found) {
      faults.add(`${name}, ${page}: ${f}`);
      console.log(`FAULT ${name}, ${page}, ${at}: ${f}`);
    }
    if (found.length || TABS.includes(page)) picture(`${name}${page.replaceAll('/', '-')}-${at}`);
  };
  go('/lifestyle');
  // The long day is on the phone.
  await find(/^80 kg$/, { ms: 120_000 });
  sh('cmd', 'overlay', 'enable-exclusive', '--category', 'com.android.internal.systemui.navbar.threebutton');
  try {
    for (const { name, dp, text, bold } of SIZES) {
      sh('settings', 'put', 'secure', 'font_weight_adjustment', String(bold));
      await sized(densityFor(dp), text);
      for (const page of [...TABS, ...PAGES]) {
        go(page);
        await wait(2500);
        await look(name, page, 'top');
        const places = () => seen().filter((n) => n.text.trim()).map((n) => `${n.text} ${n.y0}`).join();
        const first = places();
        for (let before = '', now = first, i = 0; i < 14 && now !== before; i++) {
          before = now;
          for (let k = 0; k < 3; k++) drag(W * 0.02, H * 0.8, W * 0.02, H * 0.15, 200);
          await wait(1300);
          now = places();
        }
        // A page that didn't move is shorter than the screen: it just ends.
        await look(name, page, places() === first ? 'whole' : 'end');
        if (!TABS.includes(page)) sh('input', 'keyevent', '4');
      }
      for (const page of SHEETS) {
        go(page);
        await wait(2500);
        await look(name, page, 'top');
        sh('input', 'keyevent', '4');
        await wait(900);
      }
    }
  } finally {
    sh('settings', 'put', 'secure', 'font_weight_adjustment', '0');
    await sized(own, '1.0');
  }
  console.log(`${looks} looks at ${TABS.length + PAGES.length + SHEETS.length} screens at ${SIZES.map((x) => x.name).join(', ')}`);
  if (faults.size) throw new Error(`${faults.size} faults:\n${[...faults].join('\n')}`);
});
