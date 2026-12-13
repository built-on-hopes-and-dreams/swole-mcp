// Render tests run real components in Node with native modules swapped for small stubs.
// Usage: node --import tsx --import ./test/stubs/register.mjs --conditions=@swole/source --test ...
import Module, { register } from 'node:module';
import { fileURLToPath } from 'node:url';

const stub = (name) => fileURLToPath(new URL(`./${name}`, import.meta.url));
const byPackage = { 'react-native': stub('react-native.tsx') };
const bySuffix = [
  ['/src/theme/ThemeProvider.tsx', stub('theme.tsx')],
  ['/src/ui/duration/DurationCell.tsx', stub('duration-cell.tsx')],
  ['/src/ui/keypad/KeypadScrollView.tsx', stub('keypad-scroll-view.tsx')],
  ['/modules/keypad-field/index.ts', stub('keypad-field.tsx')],
];

// tsx loads these .tsx files as CommonJS: map in require's resolver.
const original = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (byPackage[request]) return byPackage[request];
  const resolved = original.call(this, request, parent, ...rest);
  for (const [suffix, file] of bySuffix) if (resolved.endsWith(suffix)) return file;
  return resolved;
};

// And for ES module imports.
register('./loader.mjs', import.meta.url);
