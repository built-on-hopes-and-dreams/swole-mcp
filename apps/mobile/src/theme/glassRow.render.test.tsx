/// <reference types="node" />
// A done set's green glass (ui/energy glassRow): what is written on it stays readable where the green is strongest and weakest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio, mixColor } from '@swole/shared';
import { THEMES } from '../../test/stubs/theme';

for (const theme of THEMES)
  test(`${theme.id}: the numbers and a set's own colour on a done set`, () => {
    const c = theme.colors;
    for (const share of [theme.effects.doneTint.from, theme.effects.doneTint.to]) {
      const glass = mixColor(c.raised, c.done, share);
      const clears = (name: string, fg: string, least: number) => assert.ok(contrastRatio(fg, glass) >= least, `${name} ${fg} on ${glass}: ${contrastRatio(fg, glass).toFixed(2)}`);
      clears('ink', c.ink, 4.5);
      clears('muted', c.inkMuted, 3);
      for (const [type, fg] of Object.entries(c.setType)) clears(type, fg, 3);
    }
  });
