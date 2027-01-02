/// <reference types="node" />
// A search list scrolled for one search starts at the top for the next (found on a phone: the best match was out of sight).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import * as native from 'react-native';
import { Body } from './Text';
import { PageList } from './PageList';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const went = (native as unknown as { flatListWent: number[] }).flatListWent;

test('another question starts the list at its first row; the same one, with other rows, leaves it where it is', async (t) => {
  const list = (of: string, rows: string[]) => <PageList of={of} data={rows} renderItem={({ item }) => <Body>{item}</Body>} />;
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(list('rice', ['Plain rice']))));
  t.after(() => act(async () => r.unmount()));
  const to = async (of: string, rows: string[]) => act(async () => r.update(list(of, rows)));
  assert.deepEqual(went, [], 'it opens where it stands');
  await to('rice', ['Plain rice', 'Curd rice']);
  assert.deepEqual(went, []);
  await to('chicken soup', ['Chicken soup']);
  assert.deepEqual(went, [0]);
  await to('', []);
  assert.deepEqual(went, [0, 0]);
});
