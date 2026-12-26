/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { find, go, network, picture, seen, sh, tap, use, wait } from './phone.mjs';

const back = () => sh('input', 'keyevent', '4');
const press = async (what) => {
  tap(await find(what));
  await wait(1300);
};

await use(async () => {
  go('/profile/themes');
  await press(/^Orchid$/);
  // How long a sheet takes to come back down once the keyboard goes: pictures alone, since reading the screen slows it.
  // Going offline over Library, as the everyday round does: what the phone says of the app then.
  const named = (when) => console.log(`named ${when}: ${sh('sh', '-c', '"pidof com.swolemcp.app; echo exit $?; ps -A -o PID,PPID,NAME | grep swolemcp"').trim().replaceAll('\n', ' ; ')}`);
  go('/library');
  await wait(1500);
  named('online');
  network(false);
  go('/exercise/edit');
  for (let i = 0; i < 12; i++) named(`offline ${i}`);
  network(true);
  back();
  await wait(1500);
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
  const box = () => seen().filter((n) => n.kind.includes('EditText')).at(-1);
  go('/workout/start');
  await press(/Upper and core$/);
  await press(/^Start workout$/);
  await find(/^End$/);
  await wait(2500);
  tap(await find(/^Set 1 done$/));
  await wait(2500);
  await press(/^Set 1\b.*Options$/);
  await press(/^Set settings$/);
  const perf = await find(/^Performance$/);
  const settings = await find(/^Set settings$/);
  const note = box();
  // The box that is typed into, by what it says when empty: the note, or the workout's name behind the sheet.
  const typed = () => [...new Set(sh('dumpsys', 'input_method').match(/hintText=[^\n]*|mInputShown=\w+/g) ?? [])].join(' ');
  for (let round = 1; round <= 3; round++) {
    tap(note);
    await wait(9000);
    console.log(`round ${round} typing: ${typed()}`);
    tap({ x: perf.x, y: perf.y - 820 });
    for (let i = 1; i <= 14; i++) console.log(`round ${round} look ${i}: ${typed()}`);
    picture(`round-${round}`);
    tap(settings);
    await wait(5000);
  }
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '0');
});
