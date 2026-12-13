// Fails when two paths in one folder differ only by letter case. Windows and macOS file systems
// ignore case, so there `./Keypad` can resolve to `keypad.ts` instead of `Keypad.tsx` (TS1149,
// wrong module at runtime). Linux CI never notices, so this runs before typecheck and test.
// Usage: node scripts/check/case-names.mjs   (checks every tracked and new, unignored file)
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Extensions an import may leave off (TypeScript, Metro and Node resolution).
const RESOLVED = /\.(tsx?|jsx?|mjs|cjs|json)$/;

/** Groups of names in the same folder that clash on a case-insensitive file system. */
export function caseClashes(paths) {
  const byFolder = new Map();
  for (const path of paths) {
    const parts = path.split('/');
    for (let i = 0; i < parts.length; i++) {
      const folder = parts.slice(0, i).join('/');
      if (!byFolder.has(folder)) byFolder.set(folder, new Set());
      byFolder.get(folder).add(parts[i]);
    }
  }
  const clashes = [];
  for (const [folder, names] of byFolder) {
    // Same name ignoring case, or same import name ignoring case (Keypad.tsx vs keypad.ts).
    for (const key of [(n) => n.toLowerCase(), (n) => n.replace(RESOLVED, '').toLowerCase()]) {
      const groups = new Map();
      for (const name of names) {
        const k = key(name);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(name);
      }
      for (const group of groups.values()) {
        // Only a clash when the names differ in case; index.ts + index.tsx is fine.
        const spellings = new Set(group.map((n) => n.replace(RESOLVED, '')));
        if (group.length > 1 && spellings.size > 1) clashes.push(group.map((n) => (folder ? `${folder}/${n}` : n)).sort());
      }
    }
  }
  const seen = new Set();
  return clashes.filter((g) => !seen.has(g.join('|')) && seen.add(g.join('|')));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const paths = out.split('\0').filter(Boolean);
  const clashes = caseClashes(paths);
  if (clashes.length) {
    console.error('These names differ only by letter case, which breaks on Windows and macOS. Rename one of each:');
    for (const group of clashes) console.error(`  ${group.join('  <->  ')}`);
    process.exit(1);
  }
  console.log(`Case check: ${paths.length} files, no names that differ only by case.`);
}
