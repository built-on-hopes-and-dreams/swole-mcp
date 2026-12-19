// npm run db:check: regenerates everything the db generators write and fails on any difference
// (build spec §10.2): the baseline's GENERATED blocks (db:registry, db:checks), the lookup seed and
// the privacy table (db:lookups), and the introspected schema, row codecs and phone mirror (db:gen).
// db:gen needs Postgres binaries; without them it is skipped with a warning, except under CI.
import { PG_BIN } from '../../apps/api/src/db/pg-harness.ts';
import { checksOutput } from './checks.ts';
import { genFromHarness } from './gen.ts';
import { BASELINE, readBaseline, rel, stale, type Output } from './lib.ts';
import { lookupsOutput } from './lookups.ts';
import { registryOutput } from './registry.ts';

export async function allOutputs(): Promise<{ outputs: Output[]; skipped: string[] }> {
  const baseline = registryOutput(readBaseline());
  const withChecks = checksOutput(baseline.files[BASELINE]!);
  const outputs: Output[] = [{ files: { ...baseline.files, ...withChecks.files } }, lookupsOutput()];
  const skipped: string[] = [];
  if (PG_BIN) outputs.push(await genFromHarness());
  else skipped.push('db:gen (no Postgres binaries; set PG_BIN)');
  return { outputs, skipped };
}

export async function staleFiles(): Promise<{ stale: string[]; skipped: string[] }> {
  const { outputs, skipped } = await allOutputs();
  return { stale: outputs.flatMap(stale), skipped };
}

if (process.argv[1] === import.meta.filename) {
  void staleFiles().then(({ stale: s, skipped }) => {
    for (const k of skipped) console.warn(`db:check: skipped ${k}`);
    if (skipped.length && process.env.CI) {
      console.error('db:check: CI must run every generator');
      process.exit(1);
    }
    if (s.length) {
      console.error(`db:check: generated files are stale; run npm run db:registry, db:checks, db:lookups and db:gen:\n  ${s.map(rel).join('\n  ')}`);
      process.exit(1);
    }
    console.log('db:check: every generated file is in sync.');
  });
}
