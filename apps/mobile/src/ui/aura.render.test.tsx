/// <reference types="node" />
// The gradient on the one card a page opens on (ADR 0107): on the card itself, and everything said over it stays readable in every theme.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio, mixColor } from '@swole/shared';
import { atlas } from '../theme/atlas';
import { matcha } from '../theme/matcha';
import { obsidian } from '../theme/obsidian';
import { orchid } from '../theme/orchid';
import { ronin } from '../theme/ronin';
import { riptide } from '../theme/riptide';
import { slate } from '../theme/slate';
import { volt } from '../theme/volt';
import { auraLook } from './energy';

/** The most of a corner's light that falls under a small word on the dashboard's card at 360 dp; its figures can lie nearer. */
const UNDER_WORDS = 0.3;

for (const t of [volt, slate, orchid, ronin, obsidian, atlas, riptide, matcha]) {
  test(`${t.name}: words, plus and minus are readable over the strongest of its colours`, () => {
    const { wash, corner } = t.effects.aura;
    for (const color of t.colors.aura) {
      const under = (alpha: number) => mixColor(t.colors.surface, color, alpha);
      for (const word of ['inkMuted', 'done', 'danger'] as const) {
        const ratio = contrastRatio(t.colors[word], under(wash + corner * UNDER_WORDS));
        assert.ok(ratio >= 4.5, `${word} over ${color}: ${ratio.toFixed(2)}`);
      }
      assert.ok(contrastRatio(t.colors.ink, under(wash + corner)) >= 7, `ink over ${color}`);
    }
  });
}

test('the colours lie on the card, and what falls outside it stays closer than the card\'s own shadow', () => {
  const look = auraLook(volt);
  assert.equal(String(look.backgroundImage).match(/gradient\(/g)?.length, 3);
  assert.ok(volt.effects.aura.hint.reach < volt.effects.elevation.blur);
});
