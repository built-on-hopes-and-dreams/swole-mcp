// Bundles the API (and @swole/shared) into one ESM file so the runtime image needs no node_modules.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/server.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  outfile: 'dist/server.js',
  sourcemap: true,
  conditions: ['@swole/source'],
  logLevel: 'info',
  banner: { js: 'import { createRequire } from "module"; const require = createRequire(import.meta.url);' },
});
