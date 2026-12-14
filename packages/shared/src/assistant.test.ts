import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  customExerciseAnswerSchema,
  customExerciseJsonSchema,
  readAnswer,
  searchFilterAnswerSchema,
  searchFilterJsonSchema,
  searchFilterMessages,
} from './assistant.ts';

// Keywords react-native-executorch's JSON-schema constraint compiler takes (no anyOf/oneOf/allOf).
const SUPPORTED = new Set([
  'type', 'const', 'enum', 'properties', 'required', 'additionalProperties', 'minProperties', 'maxProperties',
  'items', 'prefixItems', 'minItems', 'maxItems', 'minLength', 'maxLength', 'minimum', 'maximum',
  'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', '$ref', '$defs', '$schema', 'title', 'description',
  '$comment', 'default', 'examples',
]);
function keywords(node: unknown, out = new Set<string>(), inProps = false): Set<string> {
  if (Array.isArray(node)) node.forEach((n) => keywords(n, out));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (!inProps) out.add(k);
      keywords(v, out, k === 'properties' || k === '$defs');
    }
  }
  return out;
}

test('both answer schemas use only keywords the constraint compiler supports', () => {
  for (const s of [searchFilterJsonSchema, customExerciseJsonSchema]) {
    const used = [...keywords(s)];
    assert.deepEqual(used.filter((k) => !SUPPORTED.has(k)), []);
    assert.equal(s.$schema, 'https://json-schema.org/draft/2020-12/schema');
  }
});

test('a valid filter answer is read; junk, unknown ids and extra keys are ignored', () => {
  const ok = { muscles: ['hamstrings'], equipment: ['dumbbell'], patterns: [], avoid: { muscles: [], equipment: ['barbell'], patterns: [] } };
  assert.deepEqual(readAnswer(searchFilterAnswerSchema, JSON.stringify(ok)), ok);
  assert.equal(readAnswer(searchFilterAnswerSchema, 'not json'), null);
  assert.equal(readAnswer(searchFilterAnswerSchema, JSON.stringify({ ...ok, muscles: ['hammies'] })), null);
  assert.equal(readAnswer(searchFilterAnswerSchema, JSON.stringify({ ...ok, why: 'because' })), null);
  assert.equal(readAnswer(searchFilterAnswerSchema, JSON.stringify({ ...ok, patterns: ['other'] })), null);
});

test('a form answer needs at least one thing to log', () => {
  const ok = { equipment: ['barbell'], categories: ['strength'], movementPattern: 'horizontal-press', metrics: ['load', 'reps'] };
  assert.deepEqual(readAnswer(customExerciseAnswerSchema, JSON.stringify(ok)), ok);
  assert.equal(readAnswer(customExerciseAnswerSchema, JSON.stringify({ ...ok, metrics: [] })), null);
  assert.equal(readAnswer(customExerciseAnswerSchema, JSON.stringify({ ...ok, muscles: [] })), null);
});

test('the search prompt carries the query as the user turn', () => {
  const m = searchFilterMessages('hammies no barbell');
  assert.equal(m.at(-1)!.content, 'hammies no barbell');
  assert.equal(m[0]!.role, 'system');
});
