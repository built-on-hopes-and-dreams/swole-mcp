/// <reference types="node" />
// The Attributions page (X-10): every food source with its licence, Open Food Facts' ODbL, the
// cooking sources, each reference set with its documents or "not entered", the exercise catalogue.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { FOOD_ATTRIBUTIONS, referenceAttributions } from '@swole/shared';
import { AttributionsList } from './Attributions';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('every dataset and licence, every reference document', async (t: TestContext) => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<AttributionsList />);
  });
  t.after(() => act(async () => r.unmount()));
  const s = JSON.stringify(r.toJSON());
  for (const a of FOOD_ATTRIBUTIONS) {
    assert.ok(s.includes(JSON.stringify(a.title).slice(1, -1)), a.title);
    assert.ok(s.includes(`Licence: ${a.licence}`), a.licence);
  }
  assert.match(s, /Open Food Facts contributors/);
  assert.match(s, /Licence: ODbL 1.0/);
  assert.match(s, /USDA Table of Nutrient Retention Factors/);
  for (const ref of referenceAttributions()) {
    assert.ok(s.includes(ref.label), ref.label);
    for (const src of ref.sources) assert.ok(s.includes(JSON.stringify(src).slice(1, -1)), src);
  }
  assert.match(s, /free-exercise-db/);
  assert.match(s, /Z-Anatomy/);
  assert.match(s, /CC BY-SA 4.0/);
});
