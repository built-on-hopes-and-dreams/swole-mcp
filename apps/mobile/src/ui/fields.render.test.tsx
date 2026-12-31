/// <reference types="node" />
// A form's rows: the value stands at the row's end beside its name, or whole under it when it doesn't fit; a date of birth reads as one date.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { DateField } from './DateField';
import { FormGroup } from './FormGroup';
import { LockedField } from './LockedField';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(el)));
  t.after(() => act(async () => r.unmount()));
  return r;
};
const styleOf = (n: ReactTestInstance) => Object.assign({}, ...[n.props.style].flat(9).filter(Boolean)) as { textAlign?: string };
const EMAIL = 'alexandra.montgomery@example.com';

test('a value stands at the end of its row, and one with no room there goes under its name from the left, never cut', async (t) => {
  const r = await render(t, <FormGroup><LockedField label="Email" value={EMAIL} why="It comes from the account you sign in with." /></FormGroup>);
  const value = () => r.root.findAll((n) => typeof n.type === 'string' && n.props.children === EMAIL)[0]!;
  assert.equal(styleOf(value()).textAlign, 'right');
  assert.ok(value().props.adjustsFontSizeToFit, 'an email has nowhere to break, so it gets smaller before it is cut');
  const [place] = r.root.findAll((n) => typeof n.type === 'string' && !!n.props.onLayout);
  await act(async () => place!.props.onLayout({ nativeEvent: { layout: { x: 0, y: 40, width: 320, height: 40 } } }));
  assert.equal(styleOf(value()).textAlign, 'left');
  await act(async () => place!.props.onLayout({ nativeEvent: { layout: { x: 90, y: 0, width: 230, height: 40 } } }));
  assert.equal(styleOf(value()).textAlign, 'right');
});

test('a date of birth is one date, its age said beside it', async (t) => {
  const r = await render(t, <FormGroup><DateField label="Date of birth" value="1998-04-12" onChange={() => {}} problem={() => null} aside="28 years" /></FormGroup>);
  const field = r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'button')[0]!;
  assert.equal(field.props.accessibilityLabel, 'Date of birth: 12 Apr 1998, 28 years');
});
