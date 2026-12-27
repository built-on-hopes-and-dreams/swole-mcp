/** Someone on the LOCAL stack, signed up or in and saving through the same sync the app uses. Refuses any address but this machine's own. */
import { randomUUID } from 'node:crypto';
import { SYNC_PROTOCOL } from '@swole/shared';

const API = process.env.EXPO_PUBLIC_API_BASE_URL;
const AUTH = process.env.EXPO_PUBLIC_SUPABASE_URL;
for (const url of [API, AUTH]) if (new URL(url).hostname !== '127.0.0.1') throw new Error(`${url} is not this machine`);

async function call(method, url, body, headers) {
  const r = await fetch(url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  if (!r.ok) throw new Error(`${new URL(url).pathname} answered ${r.status}: ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : null;
}

/** `how`: 'signup' for someone new, 'token?grant_type=password' for someone who is there. */
export async function member({ email, password }, how = 'signup') {
  const { access_token } = await call('POST', `${AUTH}/auth/v1/${how}`, { email, password }, { apikey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY });
  const headers = { authorization: `Bearer ${access_token}` };
  const clientId = randomUUID();
  await call('POST', `${API}/v1/sync/register`, { clientId, deviceId: randomUUID(), platform: 'android', appVersion: '1.0.0', protocol: SYNC_PROTOCOL }, headers);
  let id = 0;
  return {
    /** Commands, in order: each `[name, input]`. */
    async push(...commands) {
      const mutations = commands.map(([command, input]) => ({ id: ++id, changeId: randomUUID(), command, input, issuedAt: new Date().toISOString() }));
      const { results } = await call('POST', `${API}/v1/sync/push`, { clientId, protocol: SYNC_PROTOCOL, baseSeq: 0, mutations }, headers);
      for (const [i, r] of results.entries()) if (r.status !== 'committed') throw new Error(`${commands[i][0]} was not saved: ${JSON.stringify(r)}`);
    },
    /** The API's own routes (friends, posts). */
    headers,
    api: (method, path, body) => call(method, `${API}${path}`, body, headers),
    /** A file of a private bucket, as this person: its bytes, or null when it is not theirs to see. */
    async file(path) {
      const r = await fetch(`${AUTH}/storage/v1/object/authenticated/${path}`, { headers });
      return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
    },
  };
}

/** Someone new, through the first questions. */
export async function newMember({ email, password, username, name }) {
  const m = await member({ email, password });
  const at = new Date(Date.now() - 40 * 86_400_000).toISOString();
  await m.push(['set_username', { username }]);
  await m.push(['update_profile', { displayName: name, units: { system: 'metric' } }]);
  await m.push(['complete_onboarding', { birthDate: '1997-03-02', sex: 'unspecified', measurements: [{ kind: 'weight', value: 70 }, { kind: 'height', value: 1.74 }], at }]);
  return m;
}
