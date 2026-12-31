/// <reference types="node" />
// The dashboard calendar (ADR 0113): a tick above each day with a workout done, an empty ring above a planned one, today on the accent, and
// seven days in every row whatever the width, so a date never leaves its weekday.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { Routine } from '@swole/shared';
import { scope } from '../../../test/stubs/user-scope';
import { testEngine } from '../../../test/node-sqlite';
import { MonthPage } from './MonthPage';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OWNER = '00000000-0000-4000-8000-00000000ab01';
const NOW = new Date('2026-12-20T06:00:00.000Z');
const plan = (date: string, status: 'missed' | 'upcoming') => [date, [{ date, status, templateId: 'x', occurrence: 1, routine: {} as Routine }]] as const;
async function month(t: TestContext) {
  const { engine, sql } = testEngine(OWNER, { now: () => NOW });
  for (const at of ['2026-12-18T07:00:00.000+05:30', '2026-12-19T07:00:00.000+05:30', '2026-12-19T18:00:00.000+05:30'])
    sql.runSync(`INSERT INTO main.workouts (owner_id, id, name, started_at, utc_offset_min, ended_at, updated_at, seq, version) VALUES (?, ?, 'Push', ?, 330, ?, ?, 1, 1)`, OWNER, at, new Date(at).toISOString(), ...Array(2).fill(new Date(Date.parse(at) + 3600e3).toISOString()));
  scope.engine = engine;
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<MonthPage month="2026-12" tz="Asia/Kolkata" today="2026-12-20" selected="2026-12-20" onSelect={() => {}} planned={new Map([plan('2026-12-15', 'missed'), plan('2026-12-22', 'upcoming')])} />)));
  t.after(() => act(async () => r.unmount()));
  const cells = r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'button');
  const cell = (day: string) => cells.find((n) => String(n.props.accessibilityLabel).includes(day))!;
  return { r, cells, cell, says: (day: string) => cell(day).props.accessibilityLabel as string };
}

test('each day says what was done or is planned on it, and only a day to come with nothing on it can’t be opened', async (t) => {
  const { cell, says, r } = await month(t);
  assert.match(says('18 Dec'), /18 Dec, workout done$/);
  assert.match(says('19 Dec'), /, 2 workouts done$/);
  assert.match(says('17 Dec'), /17 Dec$/);
  assert.match(says('22 Dec'), /, workout planned$/);
  assert.match(says('20 Dec'), /^Today, /);
  assert.doesNotMatch(says('15 Dec'), /planned/, 'a missed one is no longer to come');
  assert.equal(cell('22 Dec').props.accessibilityState.disabled, false);
  assert.equal(cell('23 Dec').props.accessibilityState.disabled, true);
  assert.doesNotMatch(JSON.stringify(r.toJSON()), /workouts? on|Trained|Weigh-in/, 'no line over it and no key under it');
});

test('six rows of seven, each day in its own weekday’s column', async (t) => {
  const { cells } = await month(t);
  assert.equal(cells.length, 42);
  const rowOf = (n: ReactTestInstance): ReactTestInstance => ((n.props.style as { flexDirection?: string } | undefined)?.flexDirection === 'row' && typeof n.type === 'string' ? n : rowOf(n.parent!));
  const rows = [...new Set(cells.map(rowOf))];
  assert.deepEqual(rows.map((row) => cells.filter((c) => rowOf(c) === row).length), [7, 7, 7, 7, 7, 7]);
  for (const row of rows) {
    assert.notEqual((row.props.style as { flexWrap?: string }).flexWrap, 'wrap');
    assert.deepEqual(cells.filter((c) => rowOf(c) === row).map((c) => String(c.props.accessibilityLabel).replace('Today, ', '').slice(0, 3)), DAYS);
  }
});
