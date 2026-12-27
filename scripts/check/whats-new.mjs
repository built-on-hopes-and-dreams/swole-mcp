// An app change says what is new (ADR 0085): a push that changes what the app shows or does must add an entry to
// whatsNew.json, or phones would be told of an update that says nothing. Compares with the commit `main` had before.
//   node scripts/check/whats-new.mjs <the commit to compare with>
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const WHATS_NEW = 'apps/mobile/src/features/updates/whatsNew.json';
/** What ends up in the app, without its tests. */
const APP = [/^apps\/mobile\/(src|modules|plugins|assets)\//, /^apps\/mobile\/app\.json$/, /^packages\/shared\/src\//];
const NOT = [/\.test\.tsx?$/, /\/src\/test\//];

/** What is wrong, in words, or null. `before` and `now` are the entries' lists. */
export function problem({ files, before, now }) {
  for (let i = 0; i < now.length - 1; i++) if (now[i].id !== now[i + 1].id + 1) return `${WHATS_NEW}: newest first, each id one more than the one after it (${now[i].id} stands over ${now[i + 1].id}).`;
  const changed = files.filter((f) => f !== WHATS_NEW && APP.some((r) => r.test(f)) && !NOT.some((r) => r.test(f)));
  if (!changed.length || now[0].id > (before?.[0].id ?? 0)) return null;
  return `The app changed (${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ` and ${changed.length - 3} more` : ''}), and ${WHATS_NEW} has no new entry. Add one at the top, id ${now[0].id + 1}: what the user will notice, in their words, or "Fixes and small improvements" when they won't.`;
}

function main(base) {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
  const had = git('ls-tree', '--name-only', base, '--', WHATS_NEW).trim();
  const wrong = problem({
    files: git('diff', '--name-only', base, 'HEAD').split('\n').filter(Boolean),
    before: had ? JSON.parse(git('show', `${base}:${WHATS_NEW}`)) : null,
    now: JSON.parse(readFileSync(WHATS_NEW, 'utf8')),
  });
  if (wrong) throw new Error(wrong);
  console.log('What is new is written down.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv[2]);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
