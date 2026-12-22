// Sizes, strokes, dashes, widths and drawer heights in the lifestyle screens and the signed-in gate come from the theme
// (ADR 0002): no number or percentage in a style, a size prop, a chart stroke or a drawer's height.
// The theme files themselves, and the art's own drawing units (theme/bodyArt), are where they live.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(import.meta.dirname, '..');
const ROOTS = [
  'app/(app)/(main)/diet',
  'app/(app)/(main)/body',
  'app/(app)/(main)/sleep',
  'app/(app)/(main)/(tabs)/lifestyle.tsx',
  'app/(app)/(main)/profile/lifestyle.tsx',
  'app/(app)/(main)/profile/meal-slots.tsx',
  'app/(app)/(main)/profile/health.tsx',
  'app/(app)/(main)/(tabs)/progress.tsx',
  'features/notifications/ReminderRow.tsx',
  'features/diet',
  'features/body',
  'features/sleep',
  'features/lifestyle',
  'features/photos',
  'features/progress',
  'features/health',
  'ui/TimeChart.tsx',
  'ui/ScatterChart.tsx',
  'ui/WeekBars.tsx',
  'ui/Card.tsx',
  'ui/ProgressBar.tsx',
  'ui/PageHeader.tsx',
  'ui/TabHeader.tsx',
  'ui/StepHeader.tsx',
  'user',
];
const RULES: [string, RegExp][] = [
  ['a border width', /border(Top|Bottom|Left|Right)?Width: ?\d/],
  ['a gap', /\bgap: ?\d/],
  ['a size prop', /\b(size|height|width)=\{\d/],
  // '100%' fills its row: a fill, not a size.
  ['a percentage', /'(?!100%)\d+(\.\d+)?%'/],
  ['a drawer height', /heightRatio=\{\d/],
  ['a stroke width', /strokeWidth=\{\d/],
  ['a dash pattern', /strokeDasharray="/],
  ['an opacity', /opacity: [^,}]*\b0\.\d/],
  ['a margin', /margin(Top|Bottom)?: ?\d/],
];

function files(path: string): string[] {
  const full = join(SRC, path);
  if (statSync(full).isFile()) return [full];
  return readdirSync(full).flatMap((f) => files(join(path, f)));
}

test('the lifestyle screens and the signed-in gate take their sizes, strokes, widths and drawer heights from the theme', () => {
  const found: string[] = [];
  for (const f of ROOTS.flatMap(files).filter((f) => f.endsWith('.tsx') && !f.includes('.test.')))
    readFileSync(f, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        for (const [what, re] of RULES) if (re.test(line)) found.push(`${relative(SRC, f)}:${i + 1} ${what}`);
      });
  assert.deepEqual(found, []);
});
