// How things look is decided in ui/ and the theme (ADR 0074): a screen or feature that draws its own surface, shadow,
// outline, caps or line under a row fails here. Use or extend a kit part (Card, FormGroup, RowLine, FieldFrame, Text).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(import.meta.dirname, '..');
const RULES: [string, RegExp][] = [
  ['a line under a row (RowLine)', /border(Top|Bottom)Width/],
  ['an outline (FieldFrame, or none)', /\bborderWidth:/],
  ['a shadow (cardLook, glow)', /boxShadow|elevation:/],
  ['a surface (cardLook)', /backgroundColor: t\.colors\.surface/],
  ['caps (Text)', /textTransform|toUpperCase\(\)\}/],
  ['a gradient (energy.ts)', /linear-gradient|radial-gradient/],
  ['a date of its own (lib/dates)', /toLocale(Date|Time)String|DateTimeFormat\((undefined|'en)/],
  ['a failure in its own words (whyFailed)', /\berror\??\.message\b|\be\.message : String|lastError\}/],
];
/** Files that may, and why. */
const MAY: Record<string, string> = {
  'app/(app)/(main)/workout/active.tsx': 'the running workout has a docked header of its own (ADR 0034)',
  'app/(app)/(main)/workout/template/edit.tsx': 'the template editor shares that header',
  'features/workout/WorkoutSummary.tsx': "the running workout's scoreboard",
  'features/workout/PlanCard.tsx': 'the outline is the state of the exercise: open, complete',
  'features/workout/MemberBadge.tsx': 'an empty place in a superset',
  'features/workout/WorkoutTitleInput.tsx': 'the title turns into a box while it is edited',
  'features/calendar/MonthDays.tsx': 'the outline is data: a planned workout, the day chosen',
  'features/muscles/MuscleReadout.tsx': 'a color scale',
  'features/social/ShareComposer.tsx': 'the picture that is shared, not a card on the page',
  'app/(app)/(main)/diet/scan.tsx': "the camera's frame",
};

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));

test('screens and features take surfaces, outlines, shadows, lines and caps from the kit', () => {
  const found: string[] = [];
  const used = new Set<string>();
  for (const f of ['app', 'features'].flatMap((d) => files(join(SRC, d))).filter((f) => f.endsWith('.tsx') && !f.includes('.test.'))) {
    const name = relative(SRC, f);
    readFileSync(f, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        for (const [what, re] of RULES)
          if (re.test(line)) {
            if (MAY[name]) used.add(name);
            else found.push(`${name}:${i + 1} ${what}`);
          }
      });
  }
  assert.deepEqual(found, []);
  assert.deepEqual(Object.keys(MAY).filter((n) => !used.has(n)), [], 'no longer needs its exception');
});
