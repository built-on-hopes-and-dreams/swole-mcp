/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { execFileSync } from 'node:child_process';
import { like, find, go, picture, seen, tap, use, wait } from './phone.mjs';

const press = async (what) => {
  tap(await find(what));
  await wait(1300);
};

// The move to the next exercise, whatever the fingers do around the tick.
let failed = false;
try {
  execFileSync('node', ['scripts/device/advance.mjs', `${process.argv[2]}/advance`], { stdio: 'inherit' });
} catch {
  failed = true;
}

await use(async () => {
  go('/profile/themes');
  await press(/^Orchid$/);
  execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', 'scripts/device/friends.mjs'], { stdio: 'inherit' });
  go('/network');
  await find(/^View post$/, { ms: 60_000 });
  await wait(3000);
  picture('posts');
  tap(seen().find(like(/^View post$/)));
  await wait(6000);
  picture('a-post-opened');
});
if (failed) process.exitCode = 1;
