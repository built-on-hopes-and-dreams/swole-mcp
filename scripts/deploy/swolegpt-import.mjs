// Who may bring a SwoleGPT account over (.github/workflows/swolegpt-import.yml, run by hand; ADR 0117). Usernames become
// account ids here, so nobody looks one up or opens Render. This repo's logs are public: no name, id or address is printed.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';
import { need, printOnlyMessages } from './lib.mjs';
import { deploy, findService, readEnv, renderApi, runningCommit } from './render.mjs';
import { readSettings } from './settings.mjs';
import { link } from './supabase.mjs';

/** The two variables for what was typed, over those set now. `idsOf` gives the account id of each username it knows. */
export async function importSettings({ who, address }, current, idsOf) {
  const typed = String(who ?? '').trim().toLowerCase();
  if (!typed) throw new Error('Say who: usernames with commas between, everyone, or nobody.');
  // Left set when the import closes: an undo needs it (ADR 0117).
  const url = String(address ?? '').trim().replace(/\/$/, '') || (current.SWOLEGPT_URL ?? '');
  if (url && !/^https:\/\/[a-z0-9.-]+$/i.test(url)) throw new Error("SwoleGPT's address is https:// and its host, with nothing after it.");
  const wanted = (allowed) => ({ ...(url ? { SWOLEGPT_URL: url } : {}), SWOLEGPT_ALLOWED: allowed });
  if (typed === 'nobody') return wanted('');
  if (!url) throw new Error("SwoleGPT's address isn't set yet: give it once.");
  if (typed === 'everyone') return wanted('*');
  const names = [...new Set(typed.split(',').map((n) => n.trim().replace(/^@/, '')))];
  const ids = await idsOf(names);
  const unknown = names.findIndex((n) => !ids.has(n));
  if (unknown >= 0) throw new Error(`Name ${unknown + 1} of ${names.length} is nobody's username in Swole. Nothing was changed.`);
  return wanted(names.map((n) => ids.get(n)).join(','));
}

export const readIds = async (sql, names) => new Map((await sql.begin('read only', (tx) => tx`select username, owner_id as id from app.profiles where username = any(${names})`)).map((r) => [r.username, r.id]));

async function main() {
  need('RENDER_API_KEY', 'SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD');
  const { inputs } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const settings = readSettings();
  const render = renderApi(process.env.RENDER_API_KEY);
  const service = await findService(render, settings.service);
  const current = await readEnv(render, service.id);
  const wanted = await importSettings(inputs, current, async (names) => {
    const { hostname, port, username } = new URL(await link(settings.ref));
    const sql = postgres({ host: hostname, port: Number(port), username, password: process.env.SUPABASE_DB_PASSWORD, database: 'postgres', ssl: 'require', max: 1, prepare: false, connect_timeout: 15 });
    try {
      return await readIds(sql, names);
    } finally {
      await sql.end({ timeout: 5 });
    }
  });
  const changed = Object.keys(wanted).filter((k) => (current[k] ?? '') !== wanted[k]);
  if (!changed.length) return console.log('It is set so already.');
  const commit = await runningCommit(render, service.id);
  if (!commit) throw new Error('No deploy of the API is live, so nothing was changed.');
  const put = async (values) => {
    for (const k of changed) await (values[k] ? render('PUT', `/services/${service.id}/env-vars/${k}`, { value: values[k] }) : render('DELETE', `/services/${service.id}/env-vars/${k}`));
  };
  await put(wanted);
  try {
    await deploy(render, service.id, commit);
  } catch (e) {
    // The API before is still the one that answers: the next deploy mustn't meet what it couldn't start with.
    await put(current);
    throw new Error(`${e.message} The settings are back as they were.`);
  }
  const health = await fetch(`${service.url}${settings.healthCheckPath}`, { signal: AbortSignal.timeout(90_000) });
  if (!health.ok) throw new Error(`The API answers HTTP ${health.status} at ${settings.healthCheckPath}.`);
  const n = wanted.SWOLEGPT_ALLOWED;
  console.log(`The import is open to ${n === '' ? 'nobody' : n === '*' ? 'everyone' : `${n.split(',').length} account(s)`}, and the API answers.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  printOnlyMessages();
  await main();
}
