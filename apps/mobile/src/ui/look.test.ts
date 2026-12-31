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
  // The scale is the theme's (`type`): a size of a screen's own is how text grew out of step (ADR 0115).
  ['a text size of its own (theme `type`)', /fontSize: ?\d|<(Display|Figure)\b[^>]*size=\{\d/],
  // Shares of a wrapping row add up to a hair more than the row at some screen zooms, and the last one drops to the next.
  ['columns of its own (ui/Columns)', /100 ?\/ ?\d|width: '(50|33|25|20)[\d.]*%'/],
];
/** What says something to a person, wherever it is written: also outside a component. */
const WORDS: [string, RegExp][] = [
  ['a date of its own (lib/dates)', /toLocale(Date|Time)String|DateTimeFormat\((undefined|'en)|\$\{[^}]*slice\(0, 10\)\}[^`]*[a-z]{3,} /],
  ['a failure in its own words (whyFailed)', /\berror\??\.message\b|\be\.message\b|lastError\}/],
];
const MAY_SAY: Record<string, string> = {
  'features/calendar/month.ts': 'a month by its name',
  'features/health/importer.ts': "kept with the run, for the log: the page says that it stopped",
  'features/health/service.ts': 'the same',
  'features/models/loaded.ts': 'for the log',
  'features/profile/data.ts': 'given its status, for whyFailed',
  'user/ProfileGate.tsx': 'whether it changed, and handed to whyFailed',
  'user/ScopeProvider.tsx': 'for the log',
};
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

test('a date is written by lib/dates, and why something failed by whyFailed', () => {
  const found: string[] = [];
  const used = new Set<string>();
  for (const f of ['app', 'features', 'ui', 'user'].flatMap((d) => files(join(SRC, d))).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.') && !f.endsWith('notSaved.ts'))) {
    const name = relative(SRC, f);
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      for (const [what, re] of WORDS) if (re.test(line)) MAY_SAY[name] ? used.add(name) : found.push(`${name}:${i + 1} ${what}`);
    });
  }
  assert.deepEqual(found, []);
  assert.deepEqual(Object.keys(MAY_SAY).filter((n) => !used.has(n)), [], 'no longer needs its exception');
});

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
