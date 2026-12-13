// Maps native-only imports to stubs in this folder. Anything not listed loads as usual.
const stub = (name) => new URL(`./${name}`, import.meta.url).href;
const byPackage = {
  'react-native': stub('react-native.tsx'),
};
const bySuffix = [
  ['/src/theme/ThemeProvider.tsx', stub('theme.tsx')],
  ['/src/ui/duration/DurationCell.tsx', stub('duration-cell.tsx')],
  ['/src/ui/keypad/KeypadScrollView.tsx', stub('keypad-scroll-view.tsx')],
  ['/modules/keypad-field/index.ts', stub('keypad-field.tsx')],
];
export async function resolve(specifier, context, next) {
  if (byPackage[specifier]) return { url: byPackage[specifier], shortCircuit: true };
  const r = await next(specifier, context);
  for (const [suffix, url] of bySuffix) if (r.url.endsWith(suffix)) return { url, shortCircuit: true };
  return r;
}
