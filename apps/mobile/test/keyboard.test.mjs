// One keyboard path (ui/keyboard/covered.ts): nothing a user types in, and nothing pinned under it, may
// end up behind a keyboard. Screens can't be laid out in Node, so this reads the source: who listens to a
// keyboard, who scrolls, and where every text field sits. It found the footer over the Height field, and
// the forms in drawers with their Save button under the number pad (app build 9, Dec 23).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';

const SRC = join(import.meta.dirname, '../src');
const files = readdirSync(SRC, { recursive: true })
  .map(String)
  .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'))
  .map((f) => ({ path: relative(SRC, join(SRC, f)).replaceAll('\\', '/'), text: readFileSync(join(SRC, f), 'utf8') }));
const using = (re) => files.filter((f) => re.test(f.text)).map((f) => f.path).sort();
const reactNative = (name) => new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from 'react-native';`);

test('no file listens to the keyboard through React Native: it can miss a keyboard that closes by itself', () => {
  assert.deepEqual(using(reactNative('KeyboardAvoidingView')), []);
  assert.deepEqual(using(reactNative('Keyboard')), []);
});

test('a vertical list or scroll view of its own is one that knows about the keyboard, or holds no field', () => {
  // Each with why it is safe. A new one belongs in Screen, Drawer or KeypadScrollView.
  const own = {
    'features/library/Shelf.tsx': 'sideways',
    'features/media/MediaStrip.tsx': 'sideways',
    'ui/ChipRow.tsx': 'sideways',
    'ui/PageList.tsx': 'fills a non-scrolling Screen, which ends at the keyboard; in a drawer it ends with KeyboardSpace',
    'ui/duration/captureFlatList.tsx': 'the duration dial',
    'ui/picker/PickerHost.tsx': 'the option list, no field',
    'ui/pill/TabScrollView.tsx': 'the view inside Screen’s KeypadScrollView, on a tab',
    'ui/reorder/SortableRows.tsx': 'rows put in order, no field',
  };
  assert.deepEqual(using(/<(ScrollView|FlatList|SectionList|Animated\.ScrollView|Animated\.FlatList)\b/), Object.keys(own).sort());
  assert.match(files.find((f) => f.path === 'features/exercises/ExerciseList.tsx').text, /ListFooterComponent=\{KeyboardSpace\}/);
});

test('every route with a text field puts it in a screen, a drawer or the workout scroll view', () => {
  const FIELD = /<(TextInput|Field|NoteField|QuantityField|SearchField|DateField|NumberCell|WorkoutTitleInput)\b/;
  const routes = files.filter((f) => f.path.startsWith('app/') && FIELD.test(f.text));
  assert.ok(routes.length > 20);
  // The parts that hold a form are one of these themselves.
  const HOLDS = { EditorPage: 'features/live/LiveForm.tsx', LivePage: 'features/live/LivePage.tsx', ReadingDrawer: 'features/body/ReadingEditor.tsx' };
  for (const path of Object.values(HOLDS)) assert.match(files.find((f) => f.path === path).text, /<(Screen|Drawer)\b/, path);
  const held = new RegExp(`<(Screen|SocialScreen|TabScreen|Drawer|KeypadScrollView|${Object.keys(HOLDS).join('|')})\\b`);
  for (const f of routes) assert.match(f.text, held, f.path);
});

test("a form fills its drawer without a fixed height, so it can scroll when it is taller", () => {
  for (const f of files.filter((x) => /<Drawer\b/.test(x.text) && !/scroll=\{false\}/.test(x.text))) assert.doesNotMatch(f.text, /style=\{\{ flex: 1, paddingHorizontal/, f.path);
});
