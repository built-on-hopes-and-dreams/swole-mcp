/// <reference types="node" />
// The health-data consent (DPDP, lifestyle X-7) on the phone: first use shows the notice in place of
// the Lifestyle day and Agree records it and shows the day; a changed notice is asked again; Profile,
// Lifestyle says when it was given, and Withdraw (after its question) stops new records.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { CONSENT_NOTICES } from '@swole/shared';
import { opened } from '../../../test/stubs/dialog';
import { scope } from '../../../test/stubs/user-scope';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { createLiveMarks } from '../../data/marks';
import { HealthDataGate } from './HealthDataGate';
import { consentState } from './consent';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = new Date('2026-12-20T06:00:00.000Z');
const text = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());
const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  t.after(() => act(async () => r.unmount()));
  return r;
};
const press = async (r: ReactTestRenderer, label: string) => act(async () => r.root.findAll((n) => n.props.label === label && typeof n.props.onPress === 'function')[0]!.props.onPress());

test('first use: the notice in place of the day; Agree records it and the day shows', async (t) => {
  const { engine } = lifestyleEngine({ now: () => NOW, consented: false });
  scope.engine = engine;
  scope.marks = createLiveMarks({ versionOf: () => null });
  const r = await render(t, <HealthDataGate><Text>The day</Text></HealthDataGate>);
  let s = text(r);
  assert.doesNotMatch(s, /The day/);
  assert.match(s, new RegExp(CONSENT_NOTICES.health_data.title.replace(/[’']/g, '.')));
  // What is kept and what for is on the screen (DPDP Rules 2025, rule 3); nothing is said of a contact this build doesn't have.
  for (const i of CONSENT_NOTICES.health_data.items) assert.ok(s.includes(i.data) && s.includes(i.purpose), i.data);
  assert.match(s, /Stop any time/);
  assert.doesNotMatch(s, /not set yet|not published yet|Notice version|DPDP/);
  // Withdrawing, the rights and the Board are one tap away.
  await act(async () => r.root.findAll((n) => n.props.title === 'Your rights' && typeof n.props.onPress === 'function')[0]!.props.onPress());
  const sheet = text(await render(t, <>{opened.sheets.at(-1)!()}</>));
  assert.ok(sheet.includes(CONSENT_NOTICES.health_data.withdraw.slice(0, 40)) && /erase all of it/.test(sheet) && /Data Protection Board of India/.test(sheet));
  await press(r, 'Agree and start');
  await act(async () => new Promise((res) => setTimeout(res, 10)));
  s = text(r);
  assert.match(s, /The day/);
  assert.deepEqual(consentState(engine, 'health_data'), { open: { version: CONSENT_NOTICES.health_data.version, grantedAt: consentState(engine, 'health_data').open!.grantedAt }, current: true });
});

test('a consent to the same notice in earlier words holds; the day shows', async (t) => {
  const { engine, sql } = lifestyleEngine({ now: () => NOW });
  sql.runSync(`UPDATE main.consents SET notice_version = '${CONSENT_NOTICES.health_data.covers[0]}'`);
  scope.engine = engine;
  scope.marks = createLiveMarks({ versionOf: () => null });
  assert.match(text(await render(t, <HealthDataGate><Text>The day</Text></HealthDataGate>)), /The day/);
});

test('a consent to an older notice is asked again', async (t) => {
  const { engine, sql } = lifestyleEngine({ now: () => NOW });
  sql.runSync(`UPDATE main.consents SET notice_version = '2020-01-01'`);
  scope.engine = engine;
  scope.marks = createLiveMarks({ versionOf: () => null });
  const r = await render(t, <HealthDataGate><Text>The day</Text></HealthDataGate>);
  assert.doesNotMatch(text(r), /The day/);
  assert.match(text(r), /Agree to the updated notice/);
  assert.equal(consentState(engine, 'health_data').current, false);
});
