// Render's REST API (https://api-docs.render.com), as far as the pipeline uses it.
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export function renderApi(key, fetchFn = fetch) {
  return async (method, path, body) => {
    const res = await fetchFn(`https://api.render.com/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    });
    const text = await res.text();
    // Variables hold secrets, and an error might repeat what was sent.
    if (!res.ok) throw new Error(`Render ${method} ${path}: HTTP ${res.status}${path.includes('/env-vars') ? '' : ` ${text.slice(0, 300)}`}`);
    return text ? JSON.parse(text) : null;
  };
}

/** The one service of that name: its id, branch, auto-deploy setting and public https origin. */
export async function findService(render, name) {
  const found = (await render('GET', `/services?name=${encodeURIComponent(name)}&limit=20`)).map((x) => x.service).filter((s) => s.name === name);
  if (found.length !== 1) throw new Error(`Render shows ${found.length} services named ${name} for this key, not one. Create it once from render.yaml (docs/ci-cd.md).`);
  const [s] = found;
  const url = new URL(s.serviceDetails.url).origin;
  if (!url.startsWith('https://')) throw new Error(`Render gives ${name} the address ${url}, not an https one.`);
  return { id: s.id, branch: s.branch, autoDeployTrigger: s.autoDeployTrigger, url };
}

export const readEnv = async (render, id) => Object.fromEntries((await render('GET', `/services/${id}/env-vars?limit=100`)).map(({ envVar }) => [envVar.key, envVar.value]));

/** Makes the service what render.yaml says. Resolves true when something changed that a running API doesn't have yet. */
export async function applySettings(render, service, { branch, autoDeployTrigger }, wanted, log = console.log) {
  const patch = {
    ...(service.branch !== branch ? { branch } : {}),
    ...(service.autoDeployTrigger !== autoDeployTrigger ? { autoDeployTrigger } : {}),
  };
  if (Object.keys(patch).length) {
    await render('PATCH', `/services/${service.id}`, patch);
    log(`Render: set ${Object.keys(patch).join(', ')}.`);
  }
  const current = await readEnv(render, service.id);
  const changed = Object.keys(wanted).filter((k) => current[k] !== wanted[k]);
  for (const k of changed) await render('PUT', `/services/${service.id}/env-vars/${k}`, { value: wanted[k] });
  if (changed.length) log(`Render: set ${changed.join(', ')}.`);
  return changed.length > 0;
}

/**
 * The commit that runs now, or null when the newest deploy isn't the one that is live: it failed, so
 * variables or code set for it may not have reached the API yet, and it has to be deployed again.
 */
export async function liveCommit(render, id) {
  const newest = (await render('GET', `/services/${id}/deploys?limit=1`))[0]?.deploy;
  return newest?.status === 'live' ? (newest.commit?.id ?? null) : null;
}

/** The commit that answers now, whatever became of the deploys after it; null when none of the last 20 is live. */
export const runningCommit = async (render, id) => (await render('GET', `/services/${id}/deploys?limit=20`)).find(({ deploy }) => deploy.status === 'live')?.deploy.commit?.id ?? null;

const FAILED = ['build_failed', 'update_failed', 'pre_deploy_failed', 'canceled', 'deactivated'];

/** Whether the API that answers now reaches its database: false for one that can't, or is too old to say. */
export async function reachesDatabase(url, { tries = 1, waitMs = 10_000, fetchFn = fetch } = {}) {
  for (let i = 1; ; i++) {
    const res = await fetchFn(`${url}/health/database`, { signal: AbortSignal.timeout(90_000) }).catch(() => null);
    if (res?.ok) return true;
    if (i >= tries) return false;
    await sleep(waitMs);
  }
}

/** An invite as a friend and a chat's preview get it (ADR 0111): the page with its title, its picture, and the newest app's file. Throws on what doesn't answer. */
export async function checkInvites(url, { fetchFn = fetch } = {}) {
  const get = async (path, init) => {
    const res = await fetchFn(new URL(path, url).href, { ...init, signal: AbortSignal.timeout(90_000) });
    if (!res.ok) throw new Error(`Invites: ${path} answers HTTP ${res.status}.`);
    return res;
  };
  const page = await (await get('/u/a_friend')).text();
  const card = Object.fromEntries([...page.matchAll(/<meta property="og:(\w+)" content="([^"]*)">/g)].map(([, name, value]) => [name, value]));
  if (card.title !== '@a_friend invited you to Swole') throw new Error('Invites: the page has no title for a chat to show.');
  if (new URL(card.image).origin !== new URL(url).origin) throw new Error("Invites: the chat's picture is on another address.");
  const picture = await get(card.image);
  const [claim] = await (await get('/.well-known/assetlinks.json')).json();
  if (claim?.target?.package_name !== 'com.swolemcp.app') throw new Error('Invites: Android is not told which app opens them.');
  const app = await get('/get', { method: 'HEAD' });
  const size = Number(app.headers.get('content-length'));
  if (!(size > 1e7)) throw new Error(`Invites: Get the app leads to a file of ${size} bytes.`);
  return `Invites answer: "${card.title}", a picture (${picture.headers.get('content-type')}), and the app's file (${Math.round(size / 1e6)} MB).`;
}

/** Deploys `commit` and resolves once it is live. */
export async function deploy(render, id, commit, { pollMs = 10_000, limitMs = 25 * 60_000, log = console.log } = {}) {
  const recent = async () => (await render('GET', `/services/${id}/deploys?limit=20`)).map((x) => x.deploy);
  // Render may have deployed this commit by itself before the variables were set: that one is not ours.
  const before = new Set((await recent()).map((d) => d.id));
  const started = await render('POST', `/services/${id}/deploys`, { commitId: commit });
  // A 202 (queued behind another deploy) has no body: the deploy of this commit that wasn't there before is it.
  const newest = async () => (await recent()).find((d) => d.commit?.id === commit && !before.has(d.id));
  let last = null;
  for (let waited = 0; ; waited += pollMs) {
    const d = started?.id ? await render('GET', `/services/${id}/deploys/${started.id}`) : await newest();
    if (d && d.status !== last) log(`Render: ${(last = d.status).replaceAll('_', ' ')}`);
    if (d?.status === 'live') return;
    if (d && FAILED.includes(d.status)) throw Object.assign(new Error(`Render's deploy ended as ${d.status}. Its log is on the service's page in Render.`), { ended: true });
    if (waited >= limitMs) throw new Error(`Render's deploy is still ${last ?? 'queued'} after ${limitMs / 60_000} minutes.`);
    await sleep(pollMs);
  }
}
