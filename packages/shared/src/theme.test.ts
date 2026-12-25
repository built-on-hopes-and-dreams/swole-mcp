import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio, mixColor, themeColors, withAlpha, type ThemeSourceColors } from './theme.ts';
import { SLATE_COLORS, SLATE_TINT } from './slate.ts';
import { VOLT_COLORS, VOLT_TINT } from './volt.ts';

/** Every bundled theme's colours and tint. A new theme goes here so the contrast checks cover it. */
const BUNDLED = [{ id: 'volt', colors: VOLT_COLORS, tint: VOLT_TINT }, { id: 'slate', colors: SLATE_COLORS, tint: SLATE_TINT }];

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
  const colors = { surface: '#101010', accent: '#FF0000', ink: '#FFFFFF', light: '#FFFFFF', edge: '#808080' } as ThemeSourceColors;
  const c = themeColors(colors, { line: 0.5, edge: 0.25, soft: 0.1, wash: 0.05, glow: 0.4, glass: 0.1, glassEdge: 0.2, topLight: 0.05 });
  assert.equal(c.line, '#880808');
  assert.equal(c.edge, '#A06060');
  assert.equal(c.accentSoft, 'rgba(255,0,0,0.1)');
  assert.equal(c.wash, 'rgba(255,0,0,0.05)');
  assert.equal(c.glow, 'rgba(255,0,0,0.4)');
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

  test(`${theme.id}: sleep stages clear 3:1 on a card, a list's words 4.5:1 on its panel, and what is past a target stands apart`, () => {
    const c = themeColors(theme.colors, theme.tint);
    for (const [stage, color] of Object.entries(c.sleepStage)) assert.ok(contrastRatio(color, c.surface) >= 3, stage);
    for (const fg of [c.ink, c.inkMuted, c.accent, c.danger]) assert.ok(contrastRatio(fg, c.panel) >= 4.5, `${fg} on the panel`);
    assert.ok(contrastRatio(c.over, c.accent) >= 1.8 && contrastRatio(c.over, c.surface) >= 1.8, 'over');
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
