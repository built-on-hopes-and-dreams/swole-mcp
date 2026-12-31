/**
 * The five tabs from top to foot on a phone as wide as most (360 dp) and on a narrow one read with large text, with long values on
 * them (long-day.mjs): no words may run out of their card or off the screen.
 *   node scripts/device/tabs.mjs <folder for the pictures>
 */
import { H, W, density, densityFor, drag, find, go, picture, runsOut, seen, sh, use, wait } from './phone.mjs';

const TABS = [['dashboard', '/'], ['lifestyle', '/lifestyle'], ['progress', '/progress'], ['library', '/library'], ['network', '/network']];
const SIZES = [{ name: 'usual', dp: 360, text: '1.0' }, { name: 'narrow', dp: 320, text: '1.3' }];

await use(async () => {
  const faults = new Set();
  const own = density();
  go('/lifestyle');
  // The long day is on the phone.
  await find(/^80 kg$/, { ms: 120_000 });
  try {
    for (const { name, dp, text } of SIZES) {
      sh('wm', 'density', String(densityFor(dp)));
      sh('settings', 'put', 'system', 'font_scale', text);
      await wait(4000);
      for (const [tab, path] of TABS) {
        go(path);
        await wait(3500);
        let before = '';
        for (let i = 0; i < 8; i++) {
          const now = seen();
          for (const w of runsOut(now)) faults.add(`${name}, ${tab}: ${w}`);
          const places = now.map((n) => `${n.text}${n.y0}`).join();
          if (places === before) break;
          before = places;
          picture(`${name}-${tab}-${i + 1}`);
          drag(W * 0.02, H * 0.75, W * 0.02, H * 0.25, 600);
          await wait(1200);
        }
      }
    }
  } finally {
    sh('wm', 'density', String(own));
    sh('settings', 'put', 'system', 'font_scale', '1.0');
  }
  if (faults.size) throw new Error(`words run out of what holds them:\n${[...faults].join('\n')}`);
});
