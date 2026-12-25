/**
 * A made-up lifter on the LOCAL stack for the phone check (.github/workflows/device.yml): signs up, is
 * onboarded, and has two months of workouts, all through the same sign-in and sync the app uses. It
 * refuses any address but this machine's own.
 */
import { randomUUID } from 'node:crypto';
import { LIFTER, PLAN } from './lifter.mjs';

const API = process.env.EXPO_PUBLIC_API_BASE_URL;
const AUTH = process.env.EXPO_PUBLIC_SUPABASE_URL;
for (const url of [API, AUTH]) if (new URL(url).hostname !== '127.0.0.1') throw new Error(`${url} is not this machine`);

async function call(url, body, headers) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${new URL(url).pathname} answered ${r.status}: ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : null;
}

const apikey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const { access_token } = await call(`${AUTH}/auth/v1/signup`, { email: LIFTER.email, password: LIFTER.password }, { apikey });
const headers = { authorization: `Bearer ${access_token}` };
const clientId = randomUUID();
const { SYNC_PROTOCOL } = await import('@swole/shared');
await call(`${API}/v1/sync/register`, { clientId, deviceId: randomUUID(), platform: 'android', appVersion: '1.0.0', protocol: SYNC_PROTOCOL }, headers);

let id = 0;
async function push(...commands) {
  const mutations = commands.map(([command, input]) => ({ id: ++id, changeId: randomUUID(), command, input, issuedAt: new Date().toISOString() }));
  const { results } = await call(`${API}/v1/sync/push`, { clientId, protocol: SYNC_PROTOCOL, baseSeq: 0, mutations }, headers);
  for (const [i, r] of results.entries()) if (r.status !== 'committed') throw new Error(`${commands[i][0]} was not saved: ${JSON.stringify(r)}`);
}

const HOUR = 3_600_000;
const ago = (days, hours = 0) => new Date(Date.now() - days * 24 * HOUR + hours * HOUR).toISOString();
const sets = (n, values) => Array.from({ length: n }, () => ({ values }));

await push(['set_username', { username: LIFTER.username }]);
await push(['update_profile', { displayName: LIFTER.name, units: { system: 'metric' } }]);
await push(['complete_onboarding', { birthDate: '1998-04-12', sex: 'male', measurements: [{ kind: 'weight', value: 78.4 }, { kind: 'height', value: 1.78 }], at: ago(60) }]);

const PUSH = [['cat-bench', sets(4, { load: 80, reps: 8 })], ['cat-barbell-shoulder-press', sets(3, { load: 45, reps: 8 })], ['cat-triceps-pushdown', sets(3, { load: 25, reps: 12 })]];
const PULL = [['cat-barbell-deadlift', sets(3, { load: 130, reps: 5 })], ['cat-lat-pulldown', sets(4, { load: 60, reps: 10 })], ['cat-dumbbell-alternate-bicep-curl', sets(3, { load: 14, reps: 12 })]];
const LEGS = [['cat-squat', sets(4, { load: 100, reps: 6 })], ['cat-standing-barbell-calf-raise', sets(4, { load: 60, reps: 15 })]];
const RUN = [['cat-running-treadmill', sets(1, { distance: 5200, duration: 1680 })]];
/** [days ago, name, hours, exercises]. The last week holds more than the one before; the two before that, less. */
const LOG = [
  [0.4, 'Push day', 1.1, PUSH], [2, 'Pull day', 1.2, PULL], [3.5, 'Easy run', 0.5, RUN], [5, 'Leg day', 1, LEGS],
  [8, 'Push day', 1, PUSH], [10, 'Pull day', 1.1, PULL],
  [16, 'Leg day', 1, LEGS], [18, 'Push day', 1, PUSH], [21, 'Easy run', 0.6, RUN], [25, 'Pull day', 1, PULL], [28, 'Leg day', 1.1, LEGS],
  [35, 'Push day', 1, PUSH], [41, 'Pull day', 1, PULL], [48, 'Leg day', 1, LEGS],
];
for (const [days, name, hours, exercises] of LOG.reverse())
  await push(['log_workout', { name, startedAt: ago(days, -hours), endedAt: ago(days), exercises: exercises.map(([exerciseId, s]) => ({ exerciseId, sets: s })) }]);
// One side worked more than the other, and a plan with a superset and sets done by time (ADRs 0068 to 0071).
const side = (type, n) => Array.from({ length: n }, () => ({ type, values: { load: 26, reps: 10 } }));
await push(['log_workout', { name: 'Left arm behind', startedAt: ago(1, -0.5), endedAt: ago(1), exercises: [{ exerciseId: 'cat-one-arm-dumbbell-row', sets: [...side('left', 8), ...side('right', 2)] }] }]);
const rest = (n, values, restSec) => sets(n, values).map((x) => ({ ...x, restSec }));
await push(['create_template', {
  name: PLAN,
  exercises: [
    { exerciseId: 'cat-bench', sets: rest(3, { load: 72.5, reps: 10 }, 120) },
    { exerciseId: 'cat-lat-pulldown', superset: 'back and arms', sets: sets(3, { load: 60, reps: 10 }) },
    { exerciseId: 'cat-triceps-pushdown', superset: 'back and arms', sets: rest(3, { load: 25, reps: 12 }, 90) },
    { exerciseId: 'cat-plank', sets: rest(2, { duration: 20 }, 30) },
    { exerciseId: 'cat-farmers-walk', sets: rest(2, { load: 32, duration: 15 }, 60) },
  ],
}]);
// Asked for by the pictures only: the rounds start where someone new does, before the health-data notice.
if (process.env.LIFESTYLE) {
  const { lifestyleOf } = await import('./lifestyle.mjs');
  const all = lifestyleOf(new Date());
  for (let i = 0; i < all.length; i += 25) await push(...all.slice(i, i + 25));
}
console.log(`${LIFTER.name} has ${LOG.length} workouts.`);
