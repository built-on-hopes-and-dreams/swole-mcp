// Render builds apps/api/Dockerfile from the repo and deploys the latest commit of its branch.
// Push your commit first: Render deploys what's on GitHub, not your working tree.
import { need } from './lib.mjs';

need('API_DEPLOY_HOOK_URL');
const res = await fetch(process.env.API_DEPLOY_HOOK_URL, { method: 'POST' });
const body = await res.text();
if (!res.ok) {
  console.error(`Render deploy hook failed: HTTP ${res.status} ${body}`);
  process.exit(1);
}
console.log(`Render deploy started: ${body}`);
