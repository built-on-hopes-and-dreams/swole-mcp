/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes. Pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { find, go, picture, tap, use, wait } from './phone.mjs';

await use(async () => {
  go('/workout/start');
  tap(await find(/Upper and core$/));
  tap(await find(/^Start workout$/));
  await find(/^End$/);
  await wait(2500);
  // Once in each theme, the rest running.
  for (const [i, theme] of ['Volt', 'Slate', 'Ronin', 'Orchid'].entries()) {
    go('/profile/themes');
    tap(await find(new RegExp(`^${theme}$`)));
    await wait(1200);
    go('/workout/active');
    if (i === 0) tap(await find(/^Set 1 done$/));
    if (theme === 'Orchid') tap(await find(/^Set 2 done$/));
    await wait(2500);
    picture(`${theme}-resting`);
  }
});
process.env.ONLY = 'a new night and a nap,a check-in,tape measurements,targets,a progression,friends,a progress photo';
await import('./everyday.mjs');
