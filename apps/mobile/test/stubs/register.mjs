// Render tests run real components in Node with native modules swapped for small stubs.
// Usage: node --import tsx --import ./test/stubs/register.mjs --conditions=@swole/source --test ...
import Module, { register } from 'node:module';
import { byPackage, stubFor } from './map.mjs';

// React Native's bundler defines this; set it in case anything real still reads it.
globalThis.__DEV__ ??= true;

// tsx loads these .tsx files as CommonJS: map in require's resolver.
const original = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (byPackage[request]) return byPackage[request];
  const resolved = original.call(this, request, parent, ...rest);
  return stubFor(resolved) ?? resolved;
};

// And for ES module imports.
register('./loader.mjs', import.meta.url);
