/**
 * Friends for the made-up lifter on the LOCAL stack: two who train and post, one whose request waits, with
 * cheers and comments both ways. Pictures only (look.mjs); run after seed.mjs.
 */
import { LIFTER } from './lifter.mjs';
import { member, newMember } from './member.mjs';

const HOUR = 3_600_000;
const ago = (hours) => new Date(Date.now() - hours * HOUR).toISOString();
const sets = (n, values) => Array.from({ length: n }, () => ({ values }));
const lifter = await member(LIFTER, 'token?grant_type=password');

const someone = async (username, displayName, workouts) => {
  const m = await newMember({ email: `${username}@swole.test`, password: 'Friend-check-1', username, name: displayName });
  for (const [name, hours, length, exercises, note] of workouts)
    await m.push(['log_workout', { name, ...(note ? { note } : {}), startedAt: ago(hours + length), endedAt: ago(hours), exercises: exercises.map(([exerciseId, s]) => ({ exerciseId, sets: s })) }]);
  return m;
};
const befriend = async (m, username) => {
  await lifter.api('POST', '/v1/social/requests', { username });
  const { incoming } = await m.api('GET', '/v1/social/requests');
  await m.api('POST', `/v1/social/requests/${incoming[0].id}/accept`);
};

const maya = await someone('mayalifts', 'Maya Rao', [
  ['Lower body', 190, 1.1, [['cat-squat', sets(4, { load: 75, reps: 5 })], ['cat-barbell-deadlift', sets(3, { load: 95, reps: 5 })]]],
  ['Upper body', 98, 1, [['cat-bench', sets(4, { load: 45, reps: 8 })], ['cat-lat-pulldown', sets(4, { load: 45, reps: 10 })]]],
  ['Heavy lower', 3, 1.2, [['cat-squat', [...sets(2, { load: 80, reps: 5 }), { values: { load: 87.5, reps: 3 } }]], ['cat-barbell-deadlift', sets(3, { load: 105, reps: 4 })], ['cat-standing-barbell-calf-raise', sets(3, { load: 40, reps: 15 })]]],
]);
const theo = await someone('theoruns', 'Theo Lind', [
  ['Morning run', 74, 0.7, [['cat-running-treadmill', sets(1, { distance: 7400, duration: 2430 })]]],
  ['Full body', 20, 1.6, [['cat-leg-press', 140], ['cat-seated-cable-rows', 55], ['cat-squat', 90], ['cat-bench', 70], ['cat-lying-leg-curls', 40], ['cat-leg-extensions', 45], ['cat-side-lateral-raise', 10], ['cat-face-pull', 25], ['cat-barbell-curl', 30], ['cat-hammer-curls', 14]].map(([id, load]) => [id, sets(2, { load, reps: 10 })])],
  ['Push and core', 26, 0.9, [['cat-bench', sets(5, { load: 70, reps: 6 })], ['cat-barbell-shoulder-press', sets(4, { load: 40, reps: 8 })], ['cat-plank', sets(3, { duration: 60 })]]],
]);
for (const m of [lifter, maya, theo]) await m.push(['update_privacy', { leaderboard: true }]);
const ines = await someone('inesv', 'Ines Vidal', []);
await befriend(maya, 'mayalifts');
await befriend(theo, 'theoruns');
await ines.api('POST', '/v1/social/requests', { username: LIFTER.username });

const posts = async (m, username) => (await m.api('GET', `/v1/social/users/${username}/items`)).items;
const [heavy] = await posts(lifter, 'mayalifts');
await theo.api('POST', '/v1/social/requests', { username: 'mayalifts' });
const { incoming } = await maya.api('GET', '/v1/social/requests');
await maya.api('POST', `/v1/social/requests/${incoming[0].id}/accept`);
await theo.api('PUT', `/v1/social/items/${encodeURIComponent(heavy.key)}/cheer`);
await theo.api('POST', `/v1/social/items/${encodeURIComponent(heavy.key)}/comments`, { body: 'That last set moved fast' });
const [mine] = await posts(maya, LIFTER.username);
await maya.api('PUT', `/v1/social/items/${encodeURIComponent(mine.key)}/cheer`);
await maya.api('POST', `/v1/social/items/${encodeURIComponent(mine.key)}/comments`, { body: 'Strong week' });
console.log(`${LIFTER.name} has two friends and a request.`);
