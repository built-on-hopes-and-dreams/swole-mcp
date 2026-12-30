// Fails when a stretch of the app's code stands in two places: it belongs in one part that both use
// (ADR 0095). Words, numbers and layout don't count, so a copy with other labels is still a copy.
// Usage: node scripts/check/copies.mjs
import ts from 'typescript';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** A copy is this many tokens (names, operators, brackets) in a row, about six lines. Repeats shorter than this are how the code reads. */
export const LONGEST = 60;

/** A file's tokens with the line each is on: no imports, no comments, and any text or number reads as one. */
function tokensOf(name, text) {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out = [];
  const walk = (node) => {
    if (ts.isImportDeclaration(node) || (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode)) return;
    const parts = node.getChildren(file);
    if (parts.length) return parts.forEach(walk);
    const word = node.getText(file);
    if (!word.trim()) return;
    const literal = ts.isStringLiteral(node) || ts.isNumericLiteral(node) || ts.isJsxText(node);
    out.push({ word: literal ? '·' : word, line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1 });
  };
  walk(file);
  return out;
}

/** The copies among `files` ({ name, text }), longest first: { length, at: ['a.tsx:12', 'b.tsx:40'] }. */
export function copies(files, longest = LONGEST) {
  const all = files.map((f) => ({ name: f.name, tokens: tokensOf(f.name, f.text) }));
  const places = new Map();
  all.forEach(({ tokens }, file) => {
    for (let i = 0; i + longest <= tokens.length; i++) {
      const key = tokens.slice(i, i + longest).map((t) => t.word).join(' ');
      if (!places.has(key)) places.set(key, []);
      places.get(key).push([file, i]);
    }
  });
  // Matches one token apart, at the same distance, are one longer copy.
  const found = new Map();
  for (const at of places.values()) {
    for (let x = 0; x < at.length; x++) {
      for (let y = x + 1; y < at.length; y++) {
        const [[a, i], [b, j]] = [at[x], at[y]];
        // A pattern that repeats into itself (a list of like values) is no copy.
        if (a === b && j - i < longest) continue;
        const key = `${a}:${b}:${j - i}`;
        const run = found.get(key);
        if (run) run.count++;
        else found.set(key, { a, b, i, j, count: 1 });
      }
    }
  }
  return [...found.values()]
    .map(({ a, b, i, j, count }) => ({ length: count + longest - 1, at: [`${all[a].name}:${all[a].tokens[i].line}`, `${all[b].name}:${all[b].tokens[j].line}`] }))
    .sort((p, q) => q.length - p.length);
}

/** The app's own source: no tests, nothing generated. */
export function appFiles(root) {
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.|\.gen\./.test(f))
    .map((f) => ({ name: f.replaceAll('\\', '/'), text: readFileSync(join(root, f), 'utf8') }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = copies(appFiles('apps/mobile/src'), Number(process.argv[2] ?? LONGEST));
  for (const c of found) console.error(`${c.length} tokens: ${c.at.join(' and ')}`);
  if (found.length) {
    console.error(`\n${found.length} ${found.length === 1 ? 'stretch' : 'stretches'} of code in two places. Write it once in a part both use (ADR 0095).`);
    process.exit(1);
  }
}
