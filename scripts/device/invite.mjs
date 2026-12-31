/**
 * An invite, from the button that shares it to the friend it opens (ADR 0111): the message holds a web link, its page opens in the
 * phone's browser, "Open in Swole" lands on that person, and "Get the app" asks for the newest build's file.
 *   node --conditions=@swole/source --import tsx scripts/device/invite.mjs <folder for the pictures>
 */
import { LIFTER } from './lifter.mjs';
import { newMember } from './member.mjs';
import { releases } from './releases.mjs';
import { find, go, picture, sh, tap, use, wait } from './phone.mjs';

const API = process.env.EXPO_PUBLIC_API_BASE_URL;
const BROWSER = 'com.android.chrome';
/** The newest build, as the Releases page tells it. */
const FILE = 'http://127.0.0.1:4000/files/app.apk';
/** Who sent the invite this phone gets. */
const FRIEND = { email: 'ravilifts@swole.test', password: 'Friend-check-1', username: 'ravilifts', name: 'Ravi Lifts' };
await newMember(FRIEND);
const store = await releases();
store.offer({
  release: { platform: 'android', build: 99, version: '1.0.0', protocol: 1, publishedAt: new Date().toISOString(), apk: { url: FILE, size: 1, sha256: 'a'.repeat(64) }, whatsNew: [{ id: 1, date: '2026-12-31', items: ['News'] }] },
});

try {
  await use(async () => {
    go('/social/qr');
    tap(await find(/^Share invite link$/));
    await find(new RegExp(`^Add me on Swole: ${API}/u/${LIFTER.username}$`));
    await wait(1500);
    picture('invite-message');
    sh('input', 'keyevent', 'BACK');

    // A browser just installed asks about accounts, defaults and notifications first; this one is past that.
    sh('pm', 'grant', BROWSER, 'android.permission.POST_NOTIFICATIONS');
    sh('am', 'set-debug-app', '--persistent', BROWSER);
    sh('sh', '-c', `'echo "chrome --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line'`);
    sh('am', 'start', '-a', 'android.intent.action.VIEW', '-d', `${API}/u/${FRIEND.username}`, BROWSER);
    await find(new RegExp(`^@${FRIEND.username} invited you to Swole$`));
    const get = await fetch(`${API}/get`, { redirect: 'manual' });
    if (get.headers.get('location') !== FILE) throw new Error(`Get the app answered ${get.status}`);
    await wait(1500);
    picture('invite-page');
    tap(await find(/^Open in Swole$/i));
    // The name comes from the server: the page of someone who isn't there has none.
    await find(new RegExp(`^${FRIEND.name}$`));
    await wait(1500);
    picture('invite-opened');
  });
} finally {
  store.stop();
}
