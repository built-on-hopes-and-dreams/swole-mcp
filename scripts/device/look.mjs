/** Throwaway: the lists with their icons, at the user's phone's size. */
import { execFileSync } from 'node:child_process';
import { LIFTER } from './lifter.mjs';
import { H, W, drag, find, go, picture, scrollTo, seen, sh, tap, use, wait } from './phone.mjs';
if (process.argv[2] === '--log') {
  const { member } = await import('./member.mjs');
  const m = await member(LIFTER, 'token?grant_type=password');
  const at = (h) => new Date(Date.now() - h * 3_600_000).toISOString();
  await m.push(['log_food', { at: at(1), items: [{ foodId: 'f-in-roti', amount: 120 }, { foodId: 'f-in-dal-tadka', amount: 250 }] }]);
  await m.push(['create_food', { kind: 'supplement', name: 'Creatine', basisAmount: 1, basisUnit: 'unit', values: {} }]).catch((e) => console.log(`supplement: ${e.message.slice(0, 200)}`));
  process.exit();
}
execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', 'scripts/device/look.mjs', '--log'], { stdio: 'inherit' });
sh('wm', 'size', '1080x2340');
await use(async () => {
  sh('wm', 'density', '480');
  await wait(4000);
  const faults = [];
  const part = async (name, run) => { try { await run(); } catch (e) { if (/the app (ended|froze)/.test(e.message)) throw e; faults.push(`${name}: ${e.message}`); } };
  for (const theme of ['Atlas', 'Volt']) {
    await part(`theme ${theme}`, async () => { go('/profile/themes'); tap(await scrollTo(new RegExp(`^${theme}$`), 0.45, 0.99)); await wait(1500); });
    await part('prs', async () => { go('/social/u/checklifter'); tap(await find(/^PRs$/)); await find(/, Heaviest \d/); await wait(1500); picture(`${theme}-prs`); drag(W * 0.5, H * 0.75, W * 0.5, H * 0.3, 500); await wait(1000); picture(`${theme}-prs-2`); });
    for (const [name, path] of [['exercises', '/library/exercises'], ['log-food', '/diet/log'], ['food-day', '/diet/day'], ['lifts', '/progress/lifts'], ['progress', '/progress']])
      await part(name, async () => { go(path); await wait(4000); if (name === 'progress') await scrollTo(/^Strength/, 0.15, 0.5).catch(() => {}); if (name === 'food-day') { drag(W * 0.06, H * 0.8, W * 0.06, H * 0.25, 500); await wait(1000); } picture(`${theme}-${name}`); });
  }
  await part('dal', async () => { go('/diet/log'); await wait(2500); tap(await find(/Search/)); sh('input', 'text', 'milk'); await wait(3000); picture('search-milk'); });
  console.log(faults.length ? `FAULTS:\n${faults.join('\n')}` : 'no faults');
  if (faults.length) throw new Error('see FAULTS');
});
