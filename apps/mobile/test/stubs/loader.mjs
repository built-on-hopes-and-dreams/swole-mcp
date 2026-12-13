// ES module side of register.mjs: maps native-only imports to stubs. Anything not listed loads as usual.
import { byPackage, stubFor, toUrl } from './map.mjs';

export async function resolve(specifier, context, next) {
  if (byPackage[specifier]) return { url: toUrl(byPackage[specifier]), shortCircuit: true };
  const r = await next(specifier, context);
  const stub = stubFor(r.url);
  return stub ? { url: toUrl(stub), shortCircuit: true } : r;
}
