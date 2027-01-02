import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TREND_COLORS, contrastRatio, mixColor, themeColors, withAlpha, type ThemeSourceColors } from './theme.ts';
import { ORCHID_COLORS, ORCHID_TINT } from './orchid.ts';
import { ATLAS_COLORS, ATLAS_GROUND_DARKEST, ATLAS_TINT } from './atlas.ts';
import { OBSIDIAN_COLORS, OBSIDIAN_TINT } from './obsidian.ts';
import { MATCHA_COLORS, MATCHA_GROUND_DARKEST, MATCHA_TINT } from './matcha.ts';
import { RIPTIDE_COLORS, RIPTIDE_GROUND_LIGHTEST, RIPTIDE_TINT } from './riptide.ts';
import { RONIN_COLORS, RONIN_TINT } from './ronin.ts';
import { SLATE_COLORS, SLATE_TINT } from './slate.ts';
import { VOLT_COLORS, VOLT_TINT } from './volt.ts';

/** Every bundled theme's colours and tint. A new theme goes here so the contrast checks cover it. */
const BUNDLED = [{ id: 'volt', colors: VOLT_COLORS, tint: VOLT_TINT }, { id: 'slate', colors: SLATE_COLORS, tint: SLATE_TINT }, { id: 'orchid', colors: ORCHID_COLORS, tint: ORCHID_TINT }, { id: 'ronin', colors: RONIN_COLORS, tint: RONIN_TINT }, { id: 'obsidian', colors: OBSIDIAN_COLORS, tint: OBSIDIAN_TINT }, { id: 'atlas', colors: ATLAS_COLORS, tint: ATLAS_TINT }, { id: 'riptide', colors: RIPTIDE_COLORS, tint: RIPTIDE_TINT }, { id: 'matcha', colors: MATCHA_COLORS, tint: MATCHA_TINT }];

/** How far apart two colours look (CIE76), to an eye without red or without green cones too (Viénot, Brettel and Mollon 1999). */
const EYES = {
  all: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  'no red': [[0.11238, 0.88762, 0], [0.11238, 0.88762, 0], [0.00401, -0.00401, 1]],
  'no green': [[0.29275, 0.70725, 0], [0.29275, 0.70725, 0], [-0.02234, 0.02234, 1]],
};
function apart(a: string, b: string, eye: number[][]): number {
  const lab = (hex: string) => {
    const seen = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    const [r, g, bl] = eye.map((row) => row.reduce((n, k, i) => n + k * seen[i]!, 0)) as [number, number, number];
    const f = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
    const [x, y, z] = [f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047), f(0.2126 * r + 0.7152 * g + 0.0722 * bl), f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883)];
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(...p.map((v, i) => v - q[i]!));
}

test('mixColor moves each channel the given share of the way', () => {
  assert.equal(mixColor('#000000', '#FFFFFF', 0), '#000000');
  assert.equal(mixColor('#000000', '#FFFFFF', 1), '#FFFFFF');
  assert.equal(mixColor('#14171C', '#CCFF00', 0.12), '#2A3319');
});

test('withAlpha writes the colour at that opacity', () => {
  assert.equal(withAlpha('#CCFF00', 0.14), 'rgba(204,255,0,0.14)');
});

test('colour helpers refuse anything but #RRGGBB and shares outside 0–1', () => {
  assert.throws(() => mixColor('rgba(0,0,0,1)', '#FFFFFF', 0.5));
  assert.throws(() => mixColor('#FFF', '#FFFFFF', 0.5));
  assert.throws(() => mixColor('#000000', '#FFFFFF', 1.5));
  assert.throws(() => withAlpha('#000000', -0.1));
});

test('themeColors mixes the accent into lines, outlines, tints and glow, and the ink into glass', () => {
  const colors = { canvas: '#000000', raised: '#202020', surface: '#101010', accent: '#FF0000', accentEnd: '#FFFF00', ink: '#FFFFFF', light: '#FFFFFF', edge: '#808080' } as ThemeSourceColors;
  const c = themeColors(colors, { line: 0.5, edge: 0.25, soft: 0.1, wash: 0.05, glow: 0.4, glass: 0.1, glassEdge: 0.2, topLight: 0.05 });
  assert.equal(c.line, '#880808');
  assert.equal(c.edge, '#A06060');
  assert.equal(c.well, '#000000');
  assert.equal(c.accentSoft, 'rgba(255,0,0,0.1)');
  assert.equal(c.wash, 'rgba(255,0,0,0.05)');
  assert.equal(c.glow, 'rgba(255,0,0,0.4)');
  assert.deepEqual(c.aura, ['#FF00BF', '#FF0000', '#FFFF00', '#40FF00'], 'the gradient, and what lies on either side of it');
  assert.equal(c.glass, 'rgba(255,255,255,0.1)');
  assert.equal(c.glassEdge, 'rgba(255,255,255,0.2)');
  assert.equal(c.topLight, 'rgba(255,255,255,0.05)');
});

for (const theme of BUNDLED) {
  test(`${theme.id}: outlines clear 3:1 and text clears 4.5:1 on canvas, surface and raised`, () => {
    const c = themeColors(theme.colors, theme.tint);
    for (const bg of [c.canvas, c.surface, c.raised]) {
      assert.ok(contrastRatio(c.edge, bg) >= 3, `edge ${c.edge} on ${bg}`);
      assert.ok(contrastRatio(c.gold, bg) >= 3 && contrastRatio(c.silver, bg) >= 3 && contrastRatio(c.bronze, bg) >= 3, `medals on ${bg}`);
      for (const fg of [c.ink, c.inkMuted, c.accent, c.danger, c.success, ...Object.values(c.setType), ...c.superset]) assert.ok(contrastRatio(fg, bg) >= 4.5, `${fg} on ${bg}`);
    }
  });

  test(`${theme.id}: an input is darker than the card it lies on, and apart from a loading block`, () => {
    const c = themeColors(theme.colors, theme.tint);
    assert.ok(contrastRatio('#FFFFFF', c.well) > contrastRatio('#FFFFFF', c.surface), 'darker');
    assert.ok(contrastRatio(c.raised, c.canvas) >= 1.12, 'a quiet button or a chip stands apart from the page');
    assert.ok(contrastRatio(c.well, c.surface) >= 1.09, `${contrastRatio(c.well, c.surface)}`);
  });

  test(`${theme.id}: sleep stages clear 3:1 on a card, a list's words 4.5:1 on its panel, and what is past a target stands apart`, () => {
    const c = themeColors(theme.colors, theme.tint);
    for (const [stage, color] of Object.entries(c.sleepStage)) assert.ok(contrastRatio(color, c.surface) >= 3, stage);
    for (const fg of [c.ink, c.inkMuted, c.accent, c.danger]) assert.ok(contrastRatio(fg, c.panel) >= 4.5, `${fg} on the panel`);
    assert.ok(contrastRatio(c.over, c.accent) >= 1.8 && contrastRatio(c.over, c.surface) >= 1.8, 'over');
  });

  test(`${theme.id}: danger and a finished set stand apart from the accent, for colour-blind eyes too`, () => {
    const { accent, accentEnd, danger, done } = theme.colors;
    for (const [eye, matrix] of Object.entries(EYES)) {
      for (const [a, b] of [[danger, accent], [danger, accentEnd], [done, accent]] as const) {
        const far = apart(a, b, matrix);
        assert.ok(far >= 20, `${a} and ${b} are ${far.toFixed(1)} apart (${eye})`);
      }
    }
  });

  test(`${theme.id}: strength going down, staying and going up show on a card`, () => {
    const light = contrastRatio(theme.colors.surface, '#000000') > 10;
    for (const c of Object.values(TREND_COLORS[light ? 'light' : 'dark'])) assert.ok(contrastRatio(c, theme.colors.surface) >= 3, c);
  });

  test(`${theme.id}: words on a filled button clear 4.5:1 at both ends of its gradient`, () => {
    for (const bg of [theme.colors.accent, theme.colors.accentEnd]) assert.ok(contrastRatio(theme.colors.onAccent, bg) >= 4.5, bg);
  });

  test(`${theme.id}: a superset's letters clear 4.5:1 on their colours`, () => {
    for (const bg of theme.colors.superset) assert.ok(contrastRatio(theme.colors.onAccent, bg) >= 4.5, bg);
  });

  test(`${theme.id}: a ticked set's tick clears 4.5:1 and its box 3:1 on surface`, () => {
    const c = themeColors(theme.colors, theme.tint);
    assert.ok(contrastRatio(c.onDone, c.done) >= 4.5, `${c.onDone} on ${c.done}`);
    assert.ok(contrastRatio(c.done, c.surface) >= 3, `${c.done} on ${c.surface}`);
  });
}

/** The pixel of each theme's ground that words read worst on. */
const GROUNDS = { atlas: ATLAS_GROUND_DARKEST, riptide: RIPTIDE_GROUND_LIGHTEST, matcha: MATCHA_GROUND_DARKEST };
for (const [id, worst] of Object.entries(GROUNDS))
  test(`${id}: words on the page clear 4.5:1 wherever they lie on its ground`, () => {
    const theme = BUNDLED.find((x) => x.id === id)!;
    const c = themeColors(theme.colors, theme.tint);
    for (const fg of [c.ink, c.inkMuted, c.accent, c.danger]) assert.ok(contrastRatio(fg, worst) >= 4.5, `${fg}: ${contrastRatio(fg, worst)}`);
  });
