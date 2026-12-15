// Compares embedding models on the golden queries (design: "multi-qa-MiniLM is compared with MiniLM
// before choosing"), on the whole catalogue with the phone's own ranker. For each model:
//   1. npm run catalog:compare -- texts /tmp/golden-texts.json <model id, e.g. multi-qa-minilm-l6-cos-v1-xnnpack-int8>
//   2. python3 -I scripts/catalog/embed.py /tmp/golden-texts.json <model.pte> <tokenizer.json> /tmp/<model>.json
// then: npm run catalog:compare -- report /tmp/all-minilm.json /tmp/multi-qa.json
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { exerciseSchema, packVector, unpackVector } from '@swole/shared';
import type { LibraryExercise } from '../../apps/mobile/src/features/exercises/library';
import { GOLDEN_CASES, runGolden } from '../../apps/mobile/src/features/exercises/golden';
import { vectorTexts, type EmbeddedVectors } from './vectors';

/** The catalogue texts, with the golden queries as the probes embed.py embeds alongside. */
export function goldenTexts(model?: string) {
  const texts = vectorTexts();
  return { ...texts, model: model ?? texts.model, probes: GOLDEN_CASES.map((c) => c.query) };
}

function report(files: string[]) {
  const snapshot = JSON.parse(readFileSync(new URL('../../apps/mobile/src/features/exercises/catalog-snapshot.json', import.meta.url), 'utf8')) as { exercises: unknown[] };
  const items: LibraryExercise[] = snapshot.exercises.map((d) => ({ ...exerciseSchema.parse(d), custom: false, deleted: false }));
  for (const file of files) {
    const v = JSON.parse(readFileSync(file, 'utf8')) as EmbeddedVectors;
    // Catalogue vectors as the phone holds them (int8-packed); the query is embedded on the phone, unpacked.
    const rows = Object.fromEntries(Object.entries(v.rows).map(([id, vec]) => [id, unpackVector(packVector(vec), vec.length)]));
    const results = runGolden(items, { rows, queries: v.probes });
    const passed = results.filter((r) => r.pass).length;
    console.log(`\n${file} (${v.model}): ${passed} of ${results.length} golden queries pass`);
    for (const r of results) {
      const places = Object.entries(r.places).map(([id, p]) => `${id} #${p || '-'}`).join(', ');
      console.log(`  ${r.pass ? 'pass' : 'FAIL'}  "${r.query}"  ${places}  top: ${r.top.join(', ')}`);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'texts' && rest[0]) {
    // Optional model id (default: the shipped model), so each report says which model it is.
    writeFileSync(rest[0], JSON.stringify(goldenTexts(rest[1])));
    console.log(`wrote ${rest[0]}`);
  } else if (cmd === 'report' && rest.length) {
    report(rest);
  } else {
    console.error('usage: compare.ts texts <out.json> [model id] | report <vectors.json> [<vectors.json> …]');
    process.exit(2);
  }
}
