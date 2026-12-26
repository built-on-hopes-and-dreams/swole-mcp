// No text is cut off or broken inside a control (app build 9, Dec 23: "0:3" over "0" on the rest presets).
// Two ways it happens: a box with a fixed height around text that grows with the phone's text size, and
// a chip squeezed into an equal share of a row. Layout can't run in Node, so this reads every component's
// JSX: text in a fixed height must say how it stays inside (a cap on its growth, or none), chips are
// never given a share, a row of chips can wrap, and no caller sets a button's height.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

const SRC = join(import.meta.dirname, '../src');
const files = readdirSync(SRC, { recursive: true })
  .map((f) => String(f).replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'));

const TEXT = new Set(['Text', 'Label', 'Body', 'Caps', 'Display', 'Kicker', 'Animated.Text']);
const CHIP = new Set(['Chip', 'SuggestionChip', 'FilterChip', 'ToggleChip']);
const BUTTON = new Set(['PrimaryButton', 'GhostButton', 'OutlineButton']);
const CAPPED = ['maxFontSizeMultiplier', 'allowFontScaling'];
/** Taller than this holds its text at the largest system text size (2x of 16/22 on one line). */
const TALL = 64;

const nameOf = (el, src) => (ts.isJsxElement(el) ? el.openingElement : el).tagName.getText(src);
const attrs = (el) => (ts.isJsxElement(el) ? el.openingElement : el).attributes.properties.filter(ts.isJsxAttribute);

/** `prop: value` pairs an element's inline style sets itself (through arrays, conditions and pressed styles). */
function styleProps(el, src) {
  const out = [];
  const visit = (n) => {
    if (ts.isPropertyAssignment(n)) out.push([n.name.getText(src), n.initializer.getText(src)]);
    ts.forEachChild(n, visit);
  };
  for (const a of attrs(el)) if (a.name.getText(src) === 'style' && a.initializer) visit(a.initializer);
  return out;
}

function scan(text, path = 'x.tsx') {
  const src = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const consts = new Map([...text.matchAll(/const ([A-Z][A-Z_]*) = (\d+)/g)].map((m) => [m[1], Number(m[2])]));
  consts.set('CELL_H', 36).set('WELL_H', 28).set('ROW_H', 34);
  // A height that depends (`well ? WELL_H : CELL_H`) counts as its smaller one.
  const px = (v) => {
    const either = v.match(/^[^?]+\?([^:?]+):([^:?]+)$/);
    if (either) return Math.min(...either.slice(1).map((x) => px(x.trim()) ?? Infinity));
    return /^\d+$/.test(v) ? Number(v) : (consts.get(v) ?? null);
  };
  const bad = [];
  const at = (n) => `${path}:${src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1}`;
  const chipsIn = (n) => {
    // Chips straight in this element (also through a map or a condition); a mapped one stands for several.
    let count = 0;
    const walk = (c, many) => {
      if (ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c)) return void (CHIP.has(nameOf(c, src)) && (count += many ? 2 : 1));
      const maps = ts.isCallExpression(c) && /\.map$/.test(c.expression.getText(src));
      ts.forEachChild(c, (x) => walk(x, many || maps));
    };
    if (ts.isJsxElement(n)) n.children.forEach((c) => walk(c, false));
    return count;
  };
  const visit = (n, fixed, share) => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const name = nameOf(n, src);
      const own = styleProps(n, src);
      const heights = own.filter(([k]) => k === 'height').map(([, v]) => px(v)).filter((h) => h !== null && h < TALL);
      if (fixed && TEXT.has(name) && !attrs(n).some((a) => CAPPED.includes(a.name.getText(src)))) bad.push(`${at(n)} <${name}> can outgrow a fixed height of ${fixed}`);
      if (share && CHIP.has(name)) bad.push(`${at(n)} <${name}> gets a share of its row, not its own width`);
      if (BUTTON.has(name) && own.some(([k]) => k === 'height')) bad.push(`${at(n)} <${name}> is given a fixed height`);
      if (own.some(([k, v]) => k === 'flexDirection' && v === "'row'") && !own.some(([k]) => k === 'flexWrap') && chipsIn(n) > 1) bad.push(`${at(n)} a row of chips that can't wrap`);
      // A fixed height holds everything under it; a share only what sits straight in it.
      fixed = heights[0] ?? fixed;
      if (!TEXT.has(name)) share = own.some(([k, v]) => k === 'flex' && v === '1') && !own.some(([k]) => k === 'flexDirection' || k === 'flexWrap' || k === 'alignItems');
    }
    ts.forEachChild(n, (c) => visit(c, fixed, share));
  };
  visit(src, null, false);
  return bad;
}

test('the check itself sees each fault', () => {
  assert.equal(scan('const a = <Pressable style={{ height: 32 }}><Label>{x}</Label></Pressable>;').length, 1);
  assert.equal(scan('const a = <Pressable style={{ height: well ? WELL_H : CELL_H }}><Body>{x}</Body></Pressable>;').length, 1);
  assert.equal(scan('const a = <View style={{ flex: 1 }}><Chip label="0:30" /></View>;').length, 1);
  assert.equal(scan("const a = <View style={{ flexDirection: 'row' }}>{xs.map((x) => <Chip label={x} />)}</View>;").length, 1);
  assert.equal(scan('const a = <GhostButton label="End" style={{ height: 38 }} />;').length, 1);
  assert.equal(scan('const a = <Pressable style={{ minHeight: 32 }}><Label numberOfLines={1}>{x}</Label></Pressable>;').length, 0);
});

test('no control in the app cuts its text off', () => {
  assert.deepEqual(files.flatMap((f) => scan(readFileSync(join(SRC, f), 'utf8'), f)), []);
});
