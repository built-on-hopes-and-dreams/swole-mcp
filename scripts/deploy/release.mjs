// A finished app build becomes a release on this repo's GitHub page (ADR 0085): the build's file, and `latest.json`,
// which says what it is and what is new (shared release.ts). Every installed app reads the newest one from the same
// address, so publishing it is what tells the phones. Run by app-build.yml after each deploy; a build is released once.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { out } from './lib.mjs';

export const REPO = 'built-on-hopes-and-dreams/swole-mcp';
/** The address every app asks (EXPO_PUBLIC_RELEASE_URL): GitHub sends it on to the newest release's file. */
export const LATEST = `https://github.com/${REPO}/releases/latest/download/latest.json`;
export const WHATS_NEW = 'apps/mobile/src/features/updates/whatsNew.json';
const SYNC = 'packages/shared/src/sync.ts';
/** A phone behind by more than this many updates reads the newest ones. */
const NEWS_KEPT = 20;

export const tagOf = (build) => `app-build-${build}`;

/** The protocol an app of this commit speaks, read from its source. */
export function protocolIn(source) {
  const n = source.match(/^export const SYNC_PROTOCOL = (\d+);$/m)?.[1];
  if (!n) throw new Error(`${SYNC} names no SYNC_PROTOCOL`);
  return Number(n);
}

/** What `latest.json` says of a build: `news` and `sync` are the two files as they were in the build's own commit. */
export function describe({ build, news, sync, apk, now = new Date() }) {
  const number = Number(build.appBuildVersion);
  if (!Number.isInteger(number) || number < 1) throw new Error(`The build has no build number (${build.appBuildVersion})`);
  const tag = tagOf(number);
  return {
    platform: 'android',
    build: number,
    version: build.appVersion,
    protocol: protocolIn(sync),
    publishedAt: now.toISOString(),
    apk: { url: `https://github.com/${REPO}/releases/download/${tag}/swole-${number}.apk`, ...apk },
    whatsNew: JSON.parse(news).slice(0, NEWS_KEPT),
  };
}

/** The release page's words: the newest news, as a list. */
export const notes = (release) => release.whatsNew[0].items.map((i) => `- ${i}`).join('\n');

const gh = (args, o) => out(`gh ${args} --repo ${REPO}`, o);
/** Whether a build is out. A run that was cut off leaves a draft, which no phone sees: it goes, and the release is made anew. */
export function released(tag, run = gh) {
  const found = JSON.parse(run('release list --limit 100 --json tagName,isDraft')).filter((r) => r.tagName === tag);
  if (found.some((r) => !r.isDraft)) return true;
  if (found.length) run(`release delete ${tag} --yes`);
  return false;
}
/** A file as it was in a commit, or null when that commit had none. */
const at = (commit, path) => (out(`git ls-tree --name-only ${commit} -- ${path}`) ? out(`git show ${commit}:${path}`) : null);

/** Releases a finished build, unless it already was. Says what it did. */
export async function release(build) {
  const tag = tagOf(build.appBuildVersion);
  if (!/^[0-9a-f]{40}$/.test(build.gitCommitHash ?? '')) throw new Error(`Build ${build.appBuildVersion} names no commit`);
  const news = at(build.gitCommitHash, WHATS_NEW);
  if (!news) return `Build ${build.appBuildVersion} is from before the app kept its news: nothing to release.`;
  if (released(tag)) return `Build ${build.appBuildVersion} is already released.`;
  const from = build.artifacts?.applicationArchiveUrl ?? build.artifacts?.buildUrl;
  if (!from) throw new Error(`Build ${build.appBuildVersion} is finished but names no file`);
  const dir = mkdtempSync(join(tmpdir(), 'swole-release-'));
  try {
    const file = join(dir, `swole-${build.appBuildVersion}.apk`);
    const res = await fetch(from);
    if (!res.ok) throw new Error(`Expo answered HTTP ${res.status} for the build's file`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
    const hash = createHash('sha256');
    await pipeline(createReadStream(file), hash);
    const latest = describe({ build, news, sync: at(build.gitCommitHash, SYNC), apk: { size: statSync(file).size, sha256: hash.digest('hex') } });
    const json = join(dir, 'latest.json');
    writeFileSync(json, `${JSON.stringify(latest, null, 2)}\n`);
    const words = join(dir, 'notes.md');
    writeFileSync(words, notes(latest));
    // gh keeps it a draft until both files are in it: a phone that asks meanwhile still reads the release before. The tag goes on
    // main as it is now: GitHub refuses this job's token a tag on an older commit once the workflows have changed since.
    gh(`release create ${tag} "${file}" "${json}" --latest --title "Swole ${latest.version}, build ${latest.build}" --notes-file "${words}"`);
    return `Released build ${latest.build}: https://github.com/${REPO}/releases/tag/${tag}`;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
