/**
 * Photos and videos of a workout (ADR 0088) on a connected emulator (.github/workflows/device.yml), with real files:
 * chosen from the phone's gallery and taken with its camera, for a set, an exercise and the whole workout; nothing sent while
 * the workout runs; the app closed in between; sent afterwards, small and without where they were taken; a friend sees them
 * in the post but for the one kept private; deleted from the phone and from the server.
 *   node scripts/device/media.mjs <folder for the pictures>
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { H, W, drag, find, go, like, logged, open, picture, push, restarted, scrollTo, seen, setUp, sh, tap, use, wait, words } from './phone.mjs';
import { LIFTER } from './lifter.mjs';
import { member } from './member.mjs';

const OUT = process.argv[2];
const made = join(OUT, 'files');
mkdirSync(made, { recursive: true });
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const sql = (q) => run('psql', process.env.DB_URL, '-At', '-c', q).trim();
const check = (ok, what) => {
  if (!ok) throw new Error(what);
  console.log(`OK ${what}`);
};
const until = async (what, ask, ms = 180_000) => {
  for (const end = Date.now() + ms; ; await wait(3000)) {
    const v = ask();
    if (v) return v;
    if (Date.now() > end) {
      picture('never');
      throw new Error(`${what} never came; the server has ${sql("select coalesce(json_agg(json_build_object('kind', kind, 'up', uploaded_at is not null)), '[]') from app.workout_media")} and ${sql("select count(*) from storage.objects where bucket_id = 'workout-media'")} files`);
    }
  }
};

// ── the files: public-domain gym photographs (free-exercise-db), made as a phone's own, with the place in them ──
const FROM = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/a859101d633a01c4a1a920d6a8ce41dabba0705f/exercises/Barbell_Bench_Press_-_Medium_Grip';
for (const n of [0, 1]) writeFileSync(join(made, `${n}.jpg`), Buffer.from(await (await fetch(`${FROM}/${n}.jpg`)).arrayBuffer()));
const f = (name) => join(made, name);
const ff = (...args) => run('ffmpeg', '-v', 'error', '-y', ...args);
ff('-i', f('0.jpg'), '-vf', 'scale=4000:-2', '-q:v', '2', f('photo.jpg'));
run('exiftool', '-q', '-overwrite_original', '-GPSLatitude=12.9716', '-GPSLatitudeRef=N', '-GPSLongitude=77.5946', '-GPSLongitudeRef=E', '-Make=Testphone', '-DateTimeOriginal=2026:12:26 10:00:00', f('photo.jpg'));
// Two positions of the lift, back and forth, as a phone films it: 1080p, 30 a second, with sound.
const film = (sec, to) =>
  ff('-loop', '1', '-t', String(sec), '-i', f('0.jpg'), '-loop', '1', '-t', String(sec), '-i', f('1.jpg'), '-f', 'lavfi', '-t', String(sec), '-i', 'sine=frequency=220',
    '-filter_complex', "[0]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,fps=30[a];[1]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,fps=30[b];[a][b]blend=all_expr='A*(0.5+0.5*cos(2*PI*T/3))+B*(0.5-0.5*cos(2*PI*T/3))',format=yuv420p[v]",
    '-map', '[v]', '-map', '2:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '17M', '-c:a', 'aac', '-metadata', 'location=+12.9716+077.5946/', '-metadata', 'location-eng=+12.9716+077.5946/', to);
film(8, f('set.mp4'));
film(75, f('long.mp4'));
check(readsPlace(f('photo.jpg')) && readsPlace(f('set.mp4')), 'the files say where they were taken before the app has them');
function readsPlace(file) {
  return /12[.\s]/.test(run('exiftool', '-n', '-GPSLatitude', '-GPSCoordinates', '-LocationInformation', file));
}
/** As a camera app keeps one: a row in the phone's media list, then its bytes. A file only copied in stays marked as unfinished, and the phone's picker leaves it out. */
const gallery = async (name) => {
  const [kind, type] = name.endsWith('.jpg') ? ['images', 'image/jpeg'] : ['video', 'video/mp4'];
  const uri = `content://media/external/${kind}/media`;
  push(f(name), `/data/local/tmp/${name}`);
  const row = () => sh(`content query --uri ${uri} --projection _id --where "_display_name='${name}'"`).match(/_id=(\d+)/)?.[1];
  // Refused until the phone has its storage ready, a while after it started.
  for (let i = 0; !row(); i++) {
    if (i === 30) throw new Error(`the phone's media list takes no ${name}`);
    if (i) await wait(2000);
    sh(`content insert --uri ${uri} --bind _display_name:s:${name} --bind mime_type:s:${type} --bind relative_path:s:DCIM/Camera || true`);
  }
  const id = row();
  sh(`content write --uri ${uri}/${id} < /data/local/tmp/${name}`);
};
for (const name of ['photo.jpg', 'set.mp4', 'long.mp4']) await gallery(name);
const indexed = () => ['images', 'video'].flatMap((k) => sh(`content query --uri content://media/external/${k}/media --projection _display_name:is_pending:duration`).match(/_display_name=.*/g) ?? []);
await wait(3000);
console.log(`the gallery has ${indexed().join(' | ')}`);
// The picker keeps a copy of that list and brings it up to date as it opens: opened by itself first, so that it is there when the app asks.
setUp();
for (let i = 1; ; i++) {
  sh('am', 'start', '-W', '-a', 'android.provider.action.PICK_IMAGES');
  await wait(6000);
  const shown = words();
  console.log(`picker, look ${i}: ${shown.slice(0, 700)}`);
  const there = seen().some(like(/^(Photo|Video)\b.*\btaken\b/i));
  if (there || i === 12) picture(there ? 'picker-ready' : 'picker-empty');
  sh('input', 'keyevent', '4');
  await wait(1500);
  sh('input', 'keyevent', '3');
  if (there) break;
  if (i === 12) {
    console.log(logged(/picker/i).slice(-80).map((l) => l.slice(0, 300)).join('\n'));
    throw new Error("the phone's picker stays empty");
  }
  await wait(8000);
}

execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', 'scripts/device/friends.mjs'], { stdio: 'inherit' });
const me = await member(LIFTER, 'token?grant_type=password');
// Signed in anew each time: a session here lasts minutes, this round far longer.
const signedIn = (email) => member({ email, password: 'Friend-check-1' }, 'token?grant_type=password');
const asFriend = () => signedIn('mayalifts@swole.test');
await me.push(['create_template', { name: 'Bench day', exercises: [['cat-bench', 80], ['cat-triceps-pushdown', 25]].map(([exerciseId, load]) => ({ exerciseId, sets: Array.from({ length: 3 }, () => ({ values: { load, reps: 5 } })) })) }]);

const press = async (what, ms = 1300) => {
  tap(await find(what));
  await wait(ms);
};
/** The same in the sheet on top: what is behind it carries the same words, and comes first. */
const pressOnTop = async (what, ms = 1300) => {
  await find(what);
  tap(seen().filter(like(what)).at(-1));
  await wait(ms);
};
/** Picks the first one of a kind in the phone's own gallery. */
const pick = async (what) => {
  await press(/^Choose from gallery$/, 3000);
  picture('gallery');
  console.log(`gallery: ${words()}`);
  tap(await find(what, { ms: 60_000 }));
  await wait(1200);
  await press(/^(Add|Done)( \(\d+\))?$/, 2500);
};
const up = () => sh('input', 'swipe', ...[W * 0.04, H * 0.35, W * 0.04, H * 0.85, 250].map((v) => String(Math.round(v))));
const mine = `owner_id = (select owner_id from app.profiles where username = '${LIFTER.username}')`;
const rows = (where = 'true') => Number(sql(`select count(*) from app.workout_media where ${mine} and ${where}`));
const objects = () => Number(sql("select count(*) from storage.objects where bucket_id = 'workout-media'"));

// What a friend shows is tried also when the user's own part ended early.
let ended = null;
await use(async () => {
  go('/profile/themes');
  await press(/^Orchid$/, 2000);
  go('/workout/start');
  await press(/Bench day$/);
  await press(/^Start workout$/i, 4000);

  // An exercise's photo, from the gallery.
  tap(seen().filter(like(/^Photo or video$/))[0] ?? (await find(/^Photo or video$/)));
  await wait(1200);
  picture('what-to-add');
  await pick(/^Photo\b.*(taken|on)/i);
  await find(/^Photo$/, { ms: 60_000 });
  picture('photo-of-an-exercise');

  // A set's video, from its options.
  await press(/^Set 1\b.*Options$/, 1500).catch(async () => {
    console.log(`the set's box is called otherwise: ${seen().filter(like(/set 1/i)).map((n) => n.says || n.text).join(' | ')}`);
    throw new Error('no set box');
  });
  await find(/^Done$/);
  picture('the-sheet-of-a-set');
  await pressOnTop(/^Add a photo or video$/);
  await pick(/^Video\b.*(0:08|\b8 sec)/i);
  await find(/^Video, 8 seconds/, { ms: 60_000 });
  picture('video-of-a-set');
  await pressOnTop(/^Done$/);
  await wait(1200);
  picture('both-on-the-card');

  // One longer than a minute, for the whole workout.
  await scrollTo(/^Add a photo or video$/);
  await press(/^Add a photo or video$/);
  await pick(/^Video\b.*(1:15|1 min)/i);
  // By place from here: a video plays, and reading a screen that moves takes this phone minutes.
  await wait(20_000);
  picture('choose-a-minute');
  const finger = (what, x) => `input motionevent ${what} ${Math.round(W * x)} ${Math.round(H * 0.814)}`;
  sh([finger('DOWN', 0.3), finger('MOVE', 0.33), finger('MOVE', 0.38), finger('MOVE', 0.44), finger('UP', 0.44)].join('; '));
  await wait(4000);
  picture('another-minute');
  tap({ x: W * 0.71, y: H * 0.923 });
  await wait(5000);
  await find(/^Video, 60 seconds/, { ms: 60_000 });
  picture('of-the-whole-workout');

  // With the phone's own camera.
  await press(/^Add a photo or video$/);
  await press(/^Take a photo$/, 5000);
  for (let i = 0; i < 6 && !seen().some(like(/^(Shutter|Take photo|Shutter button)$/i)); i++) {
    const asks = seen().find(like(/^(While using the app|Allow|Next|Got it|OK)$/i));
    if (asks) tap(asks);
    await wait(2500);
  }
  picture('the-camera');
  await press(/^(Shutter|Take photo|Shutter button)$/i, 5000);
  await press(/^(Done|OK|Confirm)$/i, 4000);
  await find(/^Photo$/, { ms: 60_000 });
  picture('taken-with-the-camera');

  await until('the four rows', () => rows() === 4);
  check(objects() === 0 && rows('uploaded_at is not null') === 0, 'nothing is sent while the workout runs');

  // The app ended by the phone: all of it is there again.
  sh('am', 'force-stop', 'com.swolemcp.app');
  restarted();
  open();
  await wait(6000);
  go('/workout/active');
  await wait(4000);
  up();
  await wait(1000);
  await find(/^Photo$/);
  await find(/^Video, 8 seconds/);
  picture('after-the-app-was-closed');

  // Tick a set of it and end the workout.
  for (const n of [1, 2, 3]) await press(new RegExp(`^Set ${n} done$`), 1500);
  await press(/^End$/i, 2000);
  await find(/^Slide to finish$/i);
  // Until it holds: on a phone this slow a drag can lose its middle.
  for (let i = 0, slide; i < 4 && (slide = seen().find(like(/^Slide to finish$/i))); i++) {
    drag(slide.x0 + 30, slide.y, slide.x1 - 10, slide.y, 900 + i * 700);
    await wait(4000);
  }
  await find(/^Continue$/, { ms: 60_000 });
  await wait(2500);
  picture('recap');

  await until('the files on the server', () => rows('uploaded_at is not null') === 4 && objects() === 8, 900_000);
  check(true, 'all four are sent once the workout is over');
  const [workout, audience] = sql(`select id, audience from app.workouts where ${mine} and name = 'Bench day'`).split('|');
  console.log(`the finished workout is seen by: ${audience}`);
  if (audience !== 'friends') await (await member(LIFTER, 'token?grant_type=password')).push(['update_workout_details', { workoutId: workout, audience: 'friends' }]);
  const [set] = JSON.parse(sql(`select json_agg(json_build_object('id', id, 'owner', owner_id, 'kind', kind, 'ms', duration_ms, 'w', width, 'h', height, 'set', set_id, 'ex', workout_exercise_id) order by duration_ms) from app.workout_media where ${mine} and duration_ms between 7000 and 9000`));
  const all = JSON.parse(sql(`select json_agg(json_build_object('id', id, 'owner', owner_id, 'kind', kind, 'ms', duration_ms, 'w', width, 'h', height)) from app.workout_media where ${mine}`));
  check(set.set && set.ex, "the set's video is on its set");
  const stranger = await signedIn('inesv@swole.test');
  let friend = await asFriend();
  for (const m of all) {
    const path = `workout-media/${m.owner}/${m.id}.${m.kind === 'video' ? 'mp4' : 'jpg'}`;
    const bytes = await friend.file(path);
    check(bytes, `a friend opens the ${m.kind}`);
    check((await stranger.file(path)) === null, `someone else does not open the ${m.kind}`);
    const file = f(`sent-${m.id}`);
    writeFileSync(file, bytes);
    const tags = run('exiftool', '-n', '-G', '-s', file);
    check(!/GPS|Location|Make|Testphone|12\.97/i.test(tags), `the ${m.kind} sent says nothing of where or with what (${Math.round(bytes.length / 1024)} KB)`);
    const seenAs = JSON.parse(run('ffprobe', '-v', 'error', '-show_entries', 'stream=codec_name,width,height:format=duration,bit_rate', '-of', 'json', file));
    console.log(`SENT ${JSON.stringify(m)} ${JSON.stringify(seenAs)}`);
    if (m.kind === 'video') {
      const v = seenAs.streams.find((s) => s.width);
      check(v.codec_name === 'h264' && Math.min(v.width, v.height) === 720 && seenAs.streams.some((s) => s.codec_name === 'aac'), 'the video is 720p H.264 with its sound');
      check(Math.abs(seenAs.format.duration * 1000 - m.ms) < 400, `it runs as long as it says (${seenAs.format.duration} s)`);
    } else check(Math.max(seenAs.streams[0].width, seenAs.streams[0].height) <= 1600, 'the photo is small');
  }

  // Full screen, and one kept to the user.
  await scrollTo(/^Video, 8 seconds/);
  await press(/^Video, 8 seconds/, 5000);
  picture('video-full-screen');
  tap({ x: W * 0.74, y: H * 0.935 });
  await wait(5000);
  picture('only-me');
  await until('the private one', () => rows("audience = 'only_me'") === 1);
  friend = await asFriend();
  check((await friend.file(`workout-media/${set.owner}/${set.id}.mp4`)) === null, 'a friend no longer opens the one kept private');
  const posts = (await friend.api('GET', `/v1/social/users/${LIFTER.username}/items`)).items;
  check(posts[0].media.length === 3 && !posts[0].media.some((m) => m.id === set.id), 'the post has the other three');
  sh('input', 'keyevent', '4');
  await wait(3000);

  go('/network');
  await wait(6000);
  picture('feed');
  const id = sql(`select workout_id from app.workout_media where id = '${set.id}'`);
  go(`/workout/history/${id}`);
  await wait(5000);
  picture('in-history');
  await scrollTo(/^Video, 8 seconds, set 1/);
  picture('in-history-on-its-exercise');
  await press(/^Photo$/, 4000);
  await press(/^Delete photo$/);
  picture('delete');
  await press(/^Delete$/, 2000);
  await until('the delete', () => rows() === 3 && objects() === 6);
  check(true, 'a deleted one is gone from the server, files and all');
  picture('after-the-delete');
}).catch((e) => {
  ended = e;
  console.log(`ENDED EARLY: ${e.message.slice(0, 1500)}`);
});

// What a friend shows the user: their posts, on the user's phone.
{
  const friend = await asFriend();
  const [w] = (await friend.api('GET', '/v1/social/users/mayalifts/items')).items;
  const id = crypto.randomUUID();
  const send = async (name, type, file) => {
    const r = await fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/storage/v1/object/workout-media/${w.ref.ownerId}/${name}`, { method: 'POST', headers: { ...friend.headers, 'content-type': type }, body: file });
    if (!r.ok) throw new Error(`the friend's file was refused: ${r.status} ${await r.text()}`);
  };
  ff('-i', f('1.jpg'), '-vf', 'scale=1600:-2', f('friend.jpg'));
  ff('-i', f('1.jpg'), '-vf', 'scale=480:-2', f('friend-thumb.jpg'));
  const { readFileSync } = await import('node:fs');
  await friend.push(['add_workout_media', { mediaId: id, workoutId: w.workout.id, kind: 'photo', width: 1600, height: 1066 }]);
  await send(`${id}.jpg`, 'image/jpeg', readFileSync(f('friend.jpg')));
  await send(`${id}-thumb.jpg`, 'image/jpeg', readFileSync(f('friend-thumb.jpg')));
  await friend.push(['finish_workout_media_upload', { mediaId: id }]);
  await use(async () => {
    go('/social/u/mayalifts');
    await wait(8000);
    picture("a-friend's-profile");
    go(`/social/post/${encodeURIComponent(w.key)}`);
    await wait(7000);
    picture("a-friend's-post");
    await press(/^Photo$/, 4000);
    picture("a-friend's-photo");
    check(!seen().some(like(/^(Delete photo|Only me)$/)), "nothing of a friend's can be changed");
  });
}
if (ended) throw ended;
