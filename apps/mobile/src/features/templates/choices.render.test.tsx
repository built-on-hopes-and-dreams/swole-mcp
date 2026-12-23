/// <reference types="node" />
// Smoke test 2 (ADR 0059): Start workout said "No templates yet" while the Library shelf showed Push
// and Pull as if they were saved ("Not used yet"), on an account with no templates. Each screen made
// its own call from its own read. Now every screen that offers templates reads one value,
// useTemplateChoices (choices.ts): saved templates, or, while there are none, the starter plans.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { scope } from '../../../test/stubs/user-scope';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { createLiveMarks } from '../../data/marks';
import { templateChoices, type TemplateChoices } from './choices';
import { useTemplateChoices } from './hooks';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('no saved templates: the starters, and only then', () => {
  const none = templateChoices([]);
  assert.equal(none.saved, false);
  assert.deepEqual(!none.saved && none.starters.map((s) => s.name), ['Push', 'Pull', 'Legs']);
  const row = { template: { id: randomUUID(), name: 'Mine', note: '', exercises: [], createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }, lastUsed: null, uses: 0 };
  const some = templateChoices([row]);
  assert.equal(some.saved, true);
  assert.deepEqual(some.saved && some.rows.map((r) => r.template.name), ['Mine']);
  assert.equal('starters' in some, false);
});

test('useTemplateChoices follows the phone: starters until a template is saved, then that template', async (t: TestContext) => {
  const { engine } = lifestyleEngine();
  scope.engine = engine;
  scope.marks = createLiveMarks({ versionOf: () => null });
  let seen: TemplateChoices | null = null;
  function Probe() {
    seen = useTemplateChoices();
    return null;
  }
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<Probe />);
  });
  t.after(() => act(async () => r.unmount()));
  assert.equal(seen!.saved, false);

  await act(async () => {
    await engine.run('create_template', { name: 'Upper', exercises: [], idempotencyKey: randomUUID() });
  });
  const after = seen as TemplateChoices | null;
  assert.ok(after?.saved);
  assert.deepEqual(after.rows.map((x) => x.template.name), ['Upper']);
});

test('every screen that offers templates reads useTemplateChoices, none decides on its own', () => {
  const app = join(import.meta.dirname, '../../app/(app)/(main)');
  const screens = ['workout/start.tsx', '(tabs)/library.tsx', 'library/templates.tsx'];
  for (const s of screens) {
    const src = readFileSync(join(app, s), 'utf8');
    assert.match(src, /useTemplateChoices\(\)/, `${s} reads useTemplateChoices`);
    assert.doesNotMatch(src, /useTemplates\(\)|starters\(\)|STARTERS/, `${s} makes no choice of its own`);
  }
});
