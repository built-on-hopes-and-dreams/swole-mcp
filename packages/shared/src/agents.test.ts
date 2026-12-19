import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCOPE_REQUIRES, type AgentScope } from './commands/define.ts';
import { toggledScopes } from './agents.ts';

test('ticking a scope that needs another ticks both; unticking the needed one drops what needs it', () => {
  assert.deepEqual(toggledScopes(['read'], 'write:body'), ['read', 'read:health', 'write:body']);
  assert.deepEqual(toggledScopes(['read', 'read:health', 'write:body', 'write:workouts'], 'read:health'), ['read', 'write:workouts']);
  assert.deepEqual(toggledScopes(['read', 'read:health', 'write:body'], 'write:body'), ['read', 'read:health'], 'unticking the dependent keeps the needed one');
  assert.deepEqual(toggledScopes(['read'], 'write:workouts'), ['read', 'write:workouts']);
  // Every grant reachable by ticking holds every scope's requirement.
  for (const s of Object.keys(SCOPE_REQUIRES) as AgentScope[]) {
    const g = toggledScopes(['read'], s);
    assert.ok(g.includes(SCOPE_REQUIRES[s]!), s);
  }
});
