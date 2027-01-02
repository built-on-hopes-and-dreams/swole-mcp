// Pictures of the SwoleGPT import, switched on, against the stand-in. Throwaway branch: never merged.
import { H, W, drag, find, go, like, picture, scrollTo, seen, sh, tap, use, wait, words } from './phone.mjs';
sh('sh', '-c', "'echo \"chrome --disable-fre --no-default-browser-check --no-first-run\" > /data/local/tmp/chrome-command-line'");
sh('am', 'set-debug-app', '--persistent', 'com.android.chrome');
sh('wm', 'size', '1080x2340');
sh('wm', 'density', '450');
const shot = async (name, ms = 1500) => (await wait(ms), picture(name), console.log(name, words()));
const down = (n = 0.35) => drag(W * 0.04, H * 0.7, W * 0.04, H * (0.7 - n), 600);
await use(async () => {
  go('/profile');
  await shot('profile', 3000);
  tap(await scrollTo(/^SwoleGPT$/, 0.2));
  await find(/^Sign in to SwoleGPT$/);
  await shot('begin');
  tap(await find(/^Sign in to SwoleGPT$/));
  await shot('begin-not-ticked');
  tap(await find(/^Finish any workout/));
  tap(await find(/^Open the app once/));
  tap(await find(/UTC|GMT|, (Asia|Europe|America|Africa)$/));
  await shot('zones', 2500);
  const box = seen().find((n) => n.kind.includes('EditText'));
  tap(box);
  await wait(1000);
  sh('input', 'text', 'kolk');
  await shot('zones-found', 2500);
  tap(await find(/^Kolkata, Asia$/));
  await shot('begin-ready');
  tap(await find(/^Sign in to SwoleGPT$/));
  await shot('signing-in', 4000);
  await find(/^Bring it over$/, { ms: 120_000 });
  await shot('review-1', 2500);
  down();
  await shot('review-2');
  // Each choice opens when it is asked for; the first chip of what opened answers for all of it.
  for (let i = 0; i < 6; i++) {
    tap(await find(/^Bring it over$/));
    await wait(2500);
    if (seen().some(like(/Updating your records|^Brought over/))) break;
    picture(`asked-${i + 1}`);
    const chip = i === 0 ? await scrollTo(/^Keep both$/, 0.2, 0.78) : await scrollTo(/^Count$/, 0.2, 0.78);
    tap(chip);
    await wait(700);
    picture(`answered-${i + 1}`);
    if (i === 0) {
      tap(await scrollTo(/^What changes, /, 0.3, 0.78));
      await shot('what-changes');
      tap(await find(/last ticked set, 1$/));
      await shot('changes', 4000);
      sh('input', 'keyevent', '4');
      await wait(1500);
    }
  }
  await shot('saving', 200);
  await find(/^Undo the import$/, { ms: 180_000 });
  await shot('saved');
  go('/');
  await shot('home-after', 6000);
  drag(W * 0.02, H * 0.7, W * 0.02, H * 0.2, 400);
  await shot('home-after-calendar', 2500);
  go('/profile');
  await wait(2500);
  tap(await scrollTo(/^SwoleGPT$/, 0.2));
  tap(await find(/^Undo the import$/));
  await shot('undo-asked');
  tap(await find(/^Take it back$/));
  await shot('undoing', 800);
  await find(/^Sign in to SwoleGPT$/, { ms: 180_000 });
  await shot('undone');
});
