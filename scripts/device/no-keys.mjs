/**
 * Loaded into the API of the phone check (`node --import`): for a while after it starts, the server can't fetch
 * the keys it checks sign-ins with, as when it wakes on a machine whose network isn't up yet.
 */
const until = Date.now() + Number(process.env.NO_KEYS_MS ?? 60_000);
const real = globalThis.fetch;
globalThis.fetch = (url, init) => (Date.now() < until && String(url).includes('jwks.json') ? Promise.reject(new TypeError('fetch failed')) : real(url, init));
