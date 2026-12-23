// What the deploy scripts need to know that isn't secret, read from the files that already say it:
// render.yaml (the API service, its branch and its plain variables). The Supabase project's id is the
// first label of its URL. Nothing here is kept a second time in GitHub or Expo.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

export function readSettings(text = readFileSync(new URL('../../render.yaml', import.meta.url), 'utf8')) {
  const { services } = parse(text);
  if (services?.length !== 1) throw new Error('render.yaml must define exactly one service.');
  const [s] = services;
  const plain = Object.fromEntries(s.envVars.filter((v) => v.value !== undefined).map((v) => [v.key, String(v.value)]));
  /** Variables render.yaml only names (`sync: false`): the pipeline works these out (api.mjs). */
  const secret = s.envVars.filter((v) => v.sync === false).map((v) => v.key);
  if (Object.keys(plain).length + secret.length !== s.envVars.length) throw new Error('Every envVar in render.yaml needs a value or sync: false.');
  const ref = new URL(plain.SUPABASE_URL).hostname.split('.')[0];
  return { service: s.name, branch: s.branch, autoDeployTrigger: s.autoDeployTrigger, healthCheckPath: s.healthCheckPath, plain, secret, ref };
}
